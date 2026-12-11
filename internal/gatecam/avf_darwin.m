//go:build darwin && !ios && cgo

#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreImage/CoreImage.h>
#import <ImageIO/ImageIO.h>
#import <IOKit/IOKitLib.h>
#import <IOKit/IOCFPlugIn.h>
#import <IOKit/usb/IOUSBLib.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "avf_darwin.h"

// Exported by avf_darwin.go
extern void slaprfAVFOnFrame(int cbID, void* data, int length, int64_t sensorTsNs, int width, int height);

int64_t slaprf_avf_host_clock_ns(void) {
    CMClockRef clk = CMClockGetHostTimeClock();
    CMTime t = CMClockGetTime(clk);
    CMTime ns = CMTimeConvertScale(t, 1000000000, kCMTimeRoundingMethod_RoundHalfAwayFromZero);
    return (int64_t)ns.value;
}

static BOOL slaprf_is_device_external(AVCaptureDevice* dev) {
    NSString* name = dev.localizedName ? dev.localizedName.lowercaseString : @"";
    if ([name containsString:@"facetime"] || [name containsString:@"built-in"] || [name containsString:@"desk view"]) {
        return NO;
    }
    if (dev.transportType == 0x75736220) { // 'usb ' (kIOAudioDeviceTransportTypeUSB)
        return YES;
    }
    NSString* model = dev.modelID ? dev.modelID : @"";
    if ([model containsString:@"VendorID_"]) {
        return YES;
    }
    if (![dev.deviceType isEqualToString:AVCaptureDeviceTypeBuiltInWideAngleCamera]) {
        return YES;
    }
    return NO;
}

static BOOL slaprf_parse_uvc_vid_pid(NSString* modelID, int* outVID, int* outPID) {
    if (!modelID) return NO;
    NSRange vr = [modelID rangeOfString:@"VendorID_"];
    NSRange pr = [modelID rangeOfString:@"ProductID_"];
    if (vr.location == NSNotFound || pr.location == NSNotFound) return NO;
    NSString* vSub = [modelID substringFromIndex:(vr.location + vr.length)];
    NSString* pSub = [modelID substringFromIndex:(pr.location + pr.length)];
    int vid = [vSub intValue];
    int pid = [pSub intValue];
    if (vid <= 0 || pid <= 0) return NO;
    *outVID = vid;
    *outPID = pid;
    return YES;
}

// Sends non-intrusive Endpoint-0 UVC 1.5 Camera Terminal + Processing Unit control requests via IOKit
// without detaching Apple's UVC video streaming driver (which owns Interface 1 while Interface 0 is VideoControl).
static void slaprf_uvc_apply_exposure_and_gain(int vid, int pid, int shutter_us, int gain_val) {
    if (vid <= 0 || pid <= 0) return;

    CFMutableDictionaryRef match = IOServiceMatching(kIOUSBDeviceClassName);
    if (!match) return;

    io_iterator_t iter = 0;
    if (IOServiceGetMatchingServices(kIOMainPortDefault, match, &iter) != KERN_SUCCESS) {
        return;
    }

    io_service_t usbService = 0;
    while ((usbService = IOIteratorNext(iter)) != 0) {
        CFNumberRef vNum = (CFNumberRef)IORegistryEntryCreateCFProperty(usbService, CFSTR(kUSBVendorID), kCFAllocatorDefault, 0);
        CFNumberRef pNum = (CFNumberRef)IORegistryEntryCreateCFProperty(usbService, CFSTR(kUSBProductID), kCFAllocatorDefault, 0);
        int curV = 0, curP = 0;
        if (vNum) { CFNumberGetValue(vNum, kCFNumberIntType, &curV); CFRelease(vNum); }
        if (pNum) { CFNumberGetValue(pNum, kCFNumberIntType, &curP); CFRelease(pNum); }

        if (curV == vid && curP == pid) {
            IOCFPlugInInterface** plugIn = NULL;
            SInt32 score = 0;
            HRESULT hr = IOCreatePlugInInterfaceForService(
                usbService,
                kIOUSBDeviceUserClientTypeID,
                kIOCFPlugInInterfaceID,
                &plugIn,
                &score
            );
            if (hr == 0 && plugIn != NULL) {
                IOUSBDeviceInterface** devIf = NULL;
                HRESULT qhr = (*plugIn)->QueryInterface(
                    plugIn,
                    CFUUIDGetUUIDBytes(kIOUSBDeviceInterfaceID),
                    (LPVOID*)&devIf
                );
                (*plugIn)->Release(plugIn);

                if (qhr == 0 && devIf != NULL) {
                    // UVC SET_CUR = 0x01, bmRequestType = 0x21 (Host-to-Device | Class | Interface)
                    // Camera Terminal ID = 1, VideoControl Interface = 0 -> wIndex = 0x0100
                    uint8_t prioZero = 0;
                    IOUSBDevRequest req;
                    memset(&req, 0, sizeof(req));
                    req.bmRequestType = USBmakebmRequestType(kUSBOut, kUSBClass, kUSBInterface);
                    req.bRequest = 0x01; // SET_CUR
                    req.wValue = (0x03 << 8); // CT_AE_PRIORITY_CONTROL = 0 (constant framerate)
                    req.wIndex = (1 << 8) | 0;
                    req.wLength = 1;
                    req.pData = &prioZero;
                    (*devIf)->DeviceRequest(devIf, &req);

                    if (shutter_us <= 0) {
                        uint8_t aeAuto = 0x08; // Aperture Priority Mode
                        memset(&req, 0, sizeof(req));
                        req.bmRequestType = USBmakebmRequestType(kUSBOut, kUSBClass, kUSBInterface);
                        req.bRequest = 0x01;
                        req.wValue = (0x02 << 8); // CT_AE_MODE_CONTROL
                        req.wIndex = (1 << 8) | 0;
                        req.wLength = 1;
                        req.pData = &aeAuto;
                        if ((*devIf)->DeviceRequest(devIf, &req) != kIOReturnSuccess) {
                            aeAuto = 0x02; // Auto Mode fallback
                            (*devIf)->DeviceRequest(devIf, &req);
                        }
                    } else {
                        uint8_t aeManual = 0x01; // Manual Mode
                        memset(&req, 0, sizeof(req));
                        req.bmRequestType = USBmakebmRequestType(kUSBOut, kUSBClass, kUSBInterface);
                        req.bRequest = 0x01;
                        req.wValue = (0x02 << 8); // CT_AE_MODE_CONTROL
                        req.wIndex = (1 << 8) | 0;
                        req.wLength = 1;
                        req.pData = &aeManual;
                        (*devIf)->DeviceRequest(devIf, &req);

                        int unitUs = (vid == 0x32e4) ? 16 : 100;
                        uint32_t steps = (uint32_t)((shutter_us + unitUs / 2) / unitUs);
                        if (steps < 1) steps = 1;
                        if (steps > 10000) steps = 10000;
                        uint8_t expLE[4] = {
                            (uint8_t)(steps & 0xFF),
                            (uint8_t)((steps >> 8) & 0xFF),
                            (uint8_t)((steps >> 16) & 0xFF),
                            (uint8_t)((steps >> 24) & 0xFF),
                        };
                        memset(&req, 0, sizeof(req));
                        req.bmRequestType = USBmakebmRequestType(kUSBOut, kUSBClass, kUSBInterface);
                        req.bRequest = 0x01;
                        req.wValue = (0x04 << 8); // CT_EXPOSURE_TIME_ABSOLUTE_CONTROL
                        req.wIndex = (1 << 8) | 0;
                        req.wLength = 4;
                        req.pData = expLE;
                        (*devIf)->DeviceRequest(devIf, &req);
                    }

                    if (gain_val >= 0) {
                        // Processing Unit ID = 2 (standard UVC PU), PU_GAIN_CONTROL = 0x04 -> wValue = 0x0400, wIndex = 0x0200
                        uint8_t gainLE[2] = {
                            (uint8_t)(gain_val & 0xFF),
                            (uint8_t)((gain_val >> 8) & 0xFF),
                        };
                        for (int puID = 2; puID <= 3; puID++) {
                            memset(&req, 0, sizeof(req));
                            req.bmRequestType = USBmakebmRequestType(kUSBOut, kUSBClass, kUSBInterface);
                            req.bRequest = 0x01;
                            req.wValue = (0x04 << 8); // PU_GAIN_CONTROL
                            req.wIndex = (uint16_t)((puID << 8) | 0);
                            req.wLength = 2;
                            req.pData = gainLE;
                            if ((*devIf)->DeviceRequest(devIf, &req) == kIOReturnSuccess) {
                                break;
                            }
                        }
                    }

                    (*devIf)->Release(devIf);
                }
            }
            IOObjectRelease(usbService);
            break;
        }
        IOObjectRelease(usbService);
    }
    IOObjectRelease(iter);
}

static BOOL slaprf_ensure_camera_permission(char** out_err) {
    AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo];
    if (status == AVAuthorizationStatusAuthorized) {
        return YES;
    }
    if (status == AVAuthorizationStatusNotDetermined) {
        __block BOOL granted = NO;
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL ok) {
            granted = ok;
            dispatch_semaphore_signal(sem);
        }];
        dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, 30LL * NSEC_PER_SEC));
        if (granted) return YES;
    }
    if (out_err) {
        *out_err = strdup("macOS Camera permission denied (enable Camera access in System Settings -> Privacy & Security -> Camera)");
    }
    return NO;
}

@interface SlapRFAVFCaptureDelegate : NSObject <AVCaptureVideoDataOutputSampleBufferDelegate>
@property (nonatomic, assign) int cbID;
@property (nonatomic, assign) int width;
@property (nonatomic, assign) int height;
@property (nonatomic, assign) int uvcVID;
@property (nonatomic, assign) int uvcPID;
@property (nonatomic, strong) AVCaptureSession* session;
@property (nonatomic, strong) AVCaptureDevice* device;
@property (nonatomic, strong) CIContext* ciContext;
@property (nonatomic, assign) CGColorSpaceRef colorSpace;
@property (nonatomic, strong) dispatch_queue_t queue;
@end

@implementation SlapRFAVFCaptureDelegate

- (instancetype)initWithCallbackID:(int)cbID {
    self = [super init];
    if (self) {
        _cbID = cbID;
        _colorSpace = CGColorSpaceCreateDeviceRGB();
        _ciContext = [CIContext contextWithOptions:@{ kCIContextUseSoftwareRenderer: @NO }];
        _queue = dispatch_queue_create("app.slaprf.gatecam.avf", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
    }
    return self;
}

- (void)dealloc {
    if (_colorSpace) {
        CGColorSpaceRelease(_colorSpace);
        _colorSpace = NULL;
    }
}

- (void)captureOutput:(AVCaptureOutput*)output
didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
       fromConnection:(AVCaptureConnection*)connection {
    @autoreleasepool {
        if (!sampleBuffer || !CMSampleBufferIsValid(sampleBuffer)) return;

        CMTime pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer);
        int64_t tsNs = 0;
        if (CMTIME_IS_VALID(pts) && !CMTIME_IS_INDEFINITE(pts)) {
            CMTime ns = CMTimeConvertScale(pts, 1000000000, kCMTimeRoundingMethod_RoundHalfAwayFromZero);
            tsNs = (int64_t)ns.value;
        } else {
            tsNs = slaprf_avf_host_clock_ns();
        }

        CMFormatDescriptionRef fmtDesc = CMSampleBufferGetFormatDescription(sampleBuffer);
        int w = self.width;
        int h = self.height;
        if (fmtDesc) {
            CMVideoDimensions dims = CMVideoFormatDescriptionGetDimensions(fmtDesc);
            if (dims.width > 0 && dims.height > 0) {
                w = dims.width;
                h = dims.height;
            }
        }

        // Fast Path: Zero-transcode hardware MJPEG ('jpeg' / 'dmb1') sample buffer straight from UVC camera
        CVImageBufferRef imgBuf = CMSampleBufferGetImageBuffer(sampleBuffer);
        if (imgBuf == NULL) {
            CMBlockBufferRef block = CMSampleBufferGetDataBuffer(sampleBuffer);
            if (!block) return;
            size_t totalLen = CMBlockBufferGetDataLength(block);
            if (totalLen < 128 || totalLen > (8 * 1024 * 1024)) return;

            size_t contigLen = 0;
            char* ptr = NULL;
            OSStatus st = CMBlockBufferGetDataPointer(block, 0, &contigLen, NULL, &ptr);
            if (st == kCMBlockBufferNoErr && ptr != NULL && contigLen == totalLen) {
                slaprfAVFOnFrame(self.cbID, (void*)ptr, (int)totalLen, tsNs, w, h);
                return;
            }

            void* tmp = malloc(totalLen);
            if (!tmp) return;
            if (CMBlockBufferCopyDataBytes(block, 0, totalLen, tmp) == kCMBlockBufferNoErr) {
                slaprfAVFOnFrame(self.cbID, tmp, (int)totalLen, tsNs, w, h);
            }
            free(tmp);
            return;
        }

        // Fallback Path: Uncompressed CVPixelBuffer (e.g. built-in FaceTime HD camera) -> hardware CIContext JPEG
        CIImage* ciImg = [CIImage imageWithCVImageBuffer:imgBuf];
        if (!ciImg) return;
        CGRect extent = ciImg.extent;
        if (extent.size.width > 1280.0) {
            CGFloat scale = 640.0 / extent.size.width;
            ciImg = [ciImg imageByApplyingTransform:CGAffineTransformMakeScale(scale, scale)];
            w = (int)llround(extent.size.width * scale);
            h = (int)llround(extent.size.height * scale);
        } else {
            w = (int)llround(extent.size.width);
            h = (int)llround(extent.size.height);
        }
        NSDictionary* opts = @{ (__bridge NSString*)kCGImageDestinationLossyCompressionQuality : @(0.76) };
        NSData* jpgData = [self.ciContext JPEGRepresentationOfImage:ciImg colorSpace:self.colorSpace options:opts];
        if (jpgData && jpgData.length > 128) {
            slaprfAVFOnFrame(self.cbID, (void*)jpgData.bytes, (int)jpgData.length, tsNs, w, h);
        }
    }
}

@end

char* slaprf_avf_discover_json(void) {
    @autoreleasepool {
        NSArray<AVCaptureDevice*>* devices = [AVCaptureDevice devicesWithMediaType:AVMediaTypeVideo];
        NSMutableArray* arr = [NSMutableArray arrayWithCapacity:devices.count];

        for (AVCaptureDevice* dev in devices) {
            NSString* uid = dev.uniqueID ?: @"";
            NSString* card = dev.localizedName ?: @"macOS Camera";
            NSString* model = dev.modelID ?: @"";
            BOOL isExt = slaprf_is_device_external(dev);
            BOOL isGlobal = [card.lowercaseString containsString:@"global shutter"];

            int maxFPS = 0;
            NSMutableSet<NSNumber*>* fpsSet = [NSMutableSet set];
            NSMutableArray* modesArr = [NSMutableArray array];

            for (AVCaptureDeviceFormat* fmt in dev.formats) {
                CMFormatDescriptionRef desc = fmt.formatDescription;
                if (!desc || CMFormatDescriptionGetMediaType(desc) != kCMMediaType_Video) continue;
                CMVideoDimensions dims = CMVideoFormatDescriptionGetDimensions(desc);
                if (dims.width < 320 || dims.height < 240) continue;
                FourCharCode sub = CMFormatDescriptionGetMediaSubType(desc);
                BOOL isMJPG = (sub == kCMVideoCodecType_JPEG || sub == kCMVideoCodecType_JPEG_OpenDML);

                for (AVFrameRateRange* rng in fmt.videoSupportedFrameRateRanges) {
                    int hi = (int)llround(rng.maxFrameRate);
                    int lo = (int)llround(rng.minFrameRate);
                    if (hi < 15) continue;
                    if (hi > maxFPS) maxFPS = hi;
                    [fpsSet addObject:@(hi)];
                    int stdTiers[6] = {30, 60, 120, 150, 200, 240};
                    for (int t = 0; t < 6; t++) {
                        int tier = stdTiers[t];
                        if (tier >= lo && tier <= hi) {
                            [fpsSet addObject:@(tier)];
                        }
                    }
                    [modesArr addObject:@{
                        @"w": @(dims.width),
                        @"h": @(dims.height),
                        @"fps": @(hi),
                        @"mjpg": @(isMJPG)
                    }];
                }
            }
            if (maxFPS == 0) {
                maxFPS = 60;
                [fpsSet addObject:@(60)];
            }

            NSArray<NSNumber*>* sortedFPS = [[fpsSet allObjects] sortedArrayUsingSelector:@selector(compare:)];
            [arr addObject:@{
                @"path": uid,
                @"card": card,
                @"busInfo": model,
                @"globalShutter": @(isGlobal),
                @"external": @(isExt),
                @"maxFps": @(maxFPS),
                @"allFps": sortedFPS,
                @"modes": modesArr
            }];
        }

        NSData* json = [NSJSONSerialization dataWithJSONObject:arr options:0 error:nil];
        if (!json) {
            return strdup("[]");
        }
        char* out = (char*)malloc(json.length + 1);
        memcpy(out, json.bytes, json.length);
        out[json.length] = '\0';
        return out;
    }
}

static int slaprf_apply_device_shutter(SlapRFAVFCaptureDelegate* del, int shutter_us) {
    AVCaptureDevice* dev = del.device;
    int appliedUs = (shutter_us > 0) ? shutter_us : 0;

    if (dev && del.uvcVID == 0) {
        NSError* err = nil;
        if ([dev lockForConfiguration:&err]) {
            if (shutter_us <= 0) {
                if ([dev isExposureModeSupported:AVCaptureExposureModeContinuousAutoExposure]) {
                    dev.exposureMode = AVCaptureExposureModeContinuousAutoExposure;
                }
            } else if ([dev isExposureModeSupported:AVCaptureExposureModeLocked]) {
                dev.exposureMode = AVCaptureExposureModeLocked;
            }
            [dev unlockForConfiguration];
        }
    }

    if (del.uvcVID > 0 && del.uvcPID > 0) {
        int gain = (shutter_us > 0) ? 190 : 128;
        slaprf_uvc_apply_exposure_and_gain(del.uvcVID, del.uvcPID, shutter_us, gain);
    }
    return appliedUs;
}

void* slaprf_avf_start_session(
    int cb_id,
    const char* unique_id,
    int width,
    int height,
    int fps,
    int shutter_us,
    int* out_actual_w,
    int* out_actual_h,
    int* out_exposure_us,
    char** out_err
) {
    @autoreleasepool {
        if (!slaprf_ensure_camera_permission(out_err)) {
            return NULL;
        }

        NSArray<AVCaptureDevice*>* devices = [AVCaptureDevice devicesWithMediaType:AVMediaTypeVideo];
        if (devices.count == 0) {
            if (out_err) *out_err = strdup("no video capture camera connected on macOS");
            return NULL;
        }

        AVCaptureDevice* chosenDev = nil;
        if (unique_id && strlen(unique_id) > 0) {
            NSString* wantID = [NSString stringWithUTF8String:unique_id];
            for (AVCaptureDevice* d in devices) {
                if ([d.uniqueID isEqualToString:wantID]) {
                    chosenDev = d;
                    break;
                }
            }
        }
        if (!chosenDev) {
            // Pick highest-scoring external / high-speed camera
            double bestDevScore = -1e12;
            for (AVCaptureDevice* d in devices) {
                BOOL isExt = slaprf_is_device_external(d);
                BOOL isGlob = [d.localizedName.lowercaseString containsString:@"global shutter"];
                double maxF = 30.0;
                for (AVCaptureDeviceFormat* f in d.formats) {
                    for (AVFrameRateRange* r in f.videoSupportedFrameRateRanges) {
                        if (r.maxFrameRate > maxF) maxF = r.maxFrameRate;
                    }
                }
                double sc = maxF + (isExt ? 5000.0 : 0.0) + (isGlob ? 10000.0 : 0.0);
                if (sc > bestDevScore) {
                    bestDevScore = sc;
                    chosenDev = d;
                }
            }
        }

        // Select best AVCaptureDeviceFormat + AVFrameRateRange matching (width, height, fps), strongly preferring MJPEG
        AVCaptureDeviceFormat* bestFmt = nil;
        AVFrameRateRange* bestRange = nil;
        BOOL bestIsMJPG = NO;
        double bestScore = -1e15;
        int wantFPS = (fps > 0) ? fps : 200;

        for (AVCaptureDeviceFormat* fmt in chosenDev.formats) {
            CMFormatDescriptionRef desc = fmt.formatDescription;
            if (!desc || CMFormatDescriptionGetMediaType(desc) != kCMMediaType_Video) continue;
            CMVideoDimensions dims = CMVideoFormatDescriptionGetDimensions(desc);
            if (dims.width < 320 || dims.height < 240) continue;
            FourCharCode sub = CMFormatDescriptionGetMediaSubType(desc);
            BOOL isMJPG = (sub == kCMVideoCodecType_JPEG || sub == kCMVideoCodecType_JPEG_OpenDML);

            for (AVFrameRateRange* rng in fmt.videoSupportedFrameRateRanges) {
                double targetF = (double)wantFPS;
                double clampedF = targetF;
                if (clampedF > rng.maxFrameRate) clampedF = rng.maxFrameRate;
                if (clampedF < rng.minFrameRate) clampedF = rng.minFrameRate;

                double fpsDiff = fabs(clampedF - targetF);
                double score = -fpsDiff * 1000.0;
                if (isMJPG) score += 600.0; // Zero-CPU hardware MJPG passthrough!
                BOOL is16x9 = fabs(((double)dims.width / (double)dims.height) - (16.0 / 9.0)) < 0.05;
                if (is16x9) score += 200.0;
                if (dims.width == width && dims.height == height) {
                    score += 180.0;
                } else if (dims.width == 1280 && dims.height == 720) {
                    score += 150.0;
                } else if (dims.width >= 640 && dims.width <= 1920) {
                    score += dims.width * 0.04;
                }

                if (score > bestScore) {
                    bestScore = score;
                    bestFmt = fmt;
                    bestRange = rng;
                    bestIsMJPG = isMJPG;
                }
            }
        }

        NSError* err = nil;
        AVCaptureDeviceInput* input = [AVCaptureDeviceInput deviceInputWithDevice:chosenDev error:&err];
        if (!input) {
            if (out_err) *out_err = strdup(err ? err.localizedDescription.UTF8String : "failed to open AVCaptureDeviceInput");
            return NULL;
        }

        AVCaptureSession* session = [[AVCaptureSession alloc] init];
        [session beginConfiguration];
        if (![session canAddInput:input]) {
            [session commitConfiguration];
            if (out_err) *out_err = strdup("AVCaptureSession cannot add camera input");
            return NULL;
        }
        [session addInput:input];

        SlapRFAVFCaptureDelegate* delegate = [[SlapRFAVFCaptureDelegate alloc] initWithCallbackID:cb_id];
        delegate.session = session;
        delegate.device = chosenDev;
        int vid = 0, pid = 0;
        if (slaprf_parse_uvc_vid_pid(chosenDev.modelID, &vid, &pid)) {
            delegate.uvcVID = vid;
            delegate.uvcPID = pid;
        }

        AVCaptureVideoDataOutput* output = [[AVCaptureVideoDataOutput alloc] init];
        output.alwaysDiscardsLateVideoFrames = YES;
        if (bestIsMJPG) {
            // Empty dictionary requests raw compressed MJPEG CMSampleBuffers without CPU decoding
            output.videoSettings = @{};
        } else {
            output.videoSettings = @{
                (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_420YpCbCr8BiPlanarFullRange)
            };
        }
        [output setSampleBufferDelegate:delegate queue:delegate.queue];
        if (![session canAddOutput:output]) {
            [session commitConfiguration];
            if (out_err) *out_err = strdup("AVCaptureSession cannot add video data output");
            return NULL;
        }
        [session addOutput:output];

        int actualW = 1280, actualH = 720;
        if (bestFmt && [chosenDev lockForConfiguration:&err]) {
            chosenDev.activeFormat = bestFmt;
            CMVideoDimensions dims = CMVideoFormatDescriptionGetDimensions(bestFmt.formatDescription);
            actualW = dims.width;
            actualH = dims.height;

            // Must set frame durations AFTER activeFormat because activeFormat resets frame durations!
            if (bestRange) {
                CMTime frameDur = bestRange.minFrameDuration;
                double wantF = (double)wantFPS;
                if (wantF >= bestRange.minFrameRate && wantF < bestRange.maxFrameRate - 0.5) {
                    frameDur = CMTimeMake(1, wantFPS);
                }
                chosenDev.activeVideoMinFrameDuration = frameDur;
                chosenDev.activeVideoMaxFrameDuration = frameDur;
            }
            [chosenDev unlockForConfiguration];
        }
        delegate.width = actualW;
        delegate.height = actualH;
        [session commitConfiguration];

        int appliedExpUs = slaprf_apply_device_shutter(delegate, shutter_us);
        [session startRunning];

        if (out_actual_w) *out_actual_w = actualW;
        if (out_actual_h) *out_actual_h = actualH;
        if (out_exposure_us) *out_exposure_us = appliedExpUs;

        return (__bridge_retained void*)delegate;
    }
}

int slaprf_avf_update_shutter(void* session_ptr, int shutter_us, int mean_luma_hint) {
    if (!session_ptr) return 1000;
    @autoreleasepool {
        SlapRFAVFCaptureDelegate* del = (__bridge SlapRFAVFCaptureDelegate*)session_ptr;
        (void)mean_luma_hint;
        return slaprf_apply_device_shutter(del, shutter_us);
    }
}

void slaprf_avf_stop_session(void* session_ptr) {
    if (!session_ptr) return;
    @autoreleasepool {
        SlapRFAVFCaptureDelegate* del = (__bridge_transfer SlapRFAVFCaptureDelegate*)session_ptr;
        if (del.session && del.session.isRunning) {
            [del.session stopRunning];
        }
        del.session = nil;
        del.device = nil;
    }
}
