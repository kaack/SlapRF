import { EDGETX_EVENTS, esc } from "./constants";
import { VirtualEdgeTXHandsetVM, preloadModuleBitmaps } from "./vm";
import type { PipOverlayConfig, SimState, SlotId, VirtualHitbox } from "./types";

export interface PipOverlayDeps {
  state: SimState;
  effectiveSlaprfUrl: () => string;
  bindCanvasEvents: (surface: HTMLElement | null, slotId: SlotId, canvasEl: HTMLCanvasElement | null) => void;
  updateHitboxesDom: (slotId: SlotId, hitboxes: VirtualHitbox[]) => void;
}

// ===================== Sleek SlapRF Vector RadioMaster TX16S PiP Overlay =====================

export const TX16S_CONSOLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="22 250 980 496">
<defs>
  <linearGradient id="slapCase" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1c1e22"/>
    <stop offset="0.45" stop-color="#14161a"/>
    <stop offset="1" stop-color="#0e1013"/>
  </linearGradient>
  <linearGradient id="slapOuterRim" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#2b2e35"/>
    <stop offset="0.5" stop-color="#181a1f"/>
    <stop offset="1" stop-color="#0b0c0f"/>
  </linearGradient>
  <linearGradient id="slapChin" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#121418"/>
    <stop offset="1" stop-color="#090a0c"/>
  </linearGradient>
  <linearGradient id="slapBezelOuter" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0c0e11"/>
    <stop offset="0.7" stop-color="#131519"/>
    <stop offset="1" stop-color="#1d2026"/>
  </linearGradient>
  <linearGradient id="slapShoulderBtn" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#24272e"/>
    <stop offset="1" stop-color="#16181d"/>
  </linearGradient>
  <linearGradient id="slapKeyCap" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#202329"/>
    <stop offset="1" stop-color="#14161a"/>
  </linearGradient>
  <linearGradient id="slapRollerWell" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0a0b0e"/>
    <stop offset="0.5" stop-color="#111317"/>
    <stop offset="1" stop-color="#0a0b0e"/>
  </linearGradient>
  <linearGradient id="slapRollerBarrel" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#14161a"/>
    <stop offset="0.28" stop-color="#282b32"/>
    <stop offset="0.52" stop-color="#333740"/>
    <stop offset="0.78" stop-color="#21242a"/>
    <stop offset="1" stop-color="#121418"/>
  </linearGradient>
  <pattern id="slapKnurl" width="6" height="6" patternUnits="userSpaceOnUse">
    <rect width="6" height="6" fill="none"/>
    <line x1="0" y1="2" x2="6" y2="2" stroke="#0b0c0f" stroke-width="1.6"/>
    <line x1="0" y1="3.4" x2="6" y2="3.4" stroke="#4c515c" stroke-opacity="0.42" stroke-width="0.9"/>
  </pattern>
  <g id="txKey">
    <path d="M1 251H77Q84 251 84 259V263L72 285Q69 290 62 290H16Q9 290 6 285L-5 263V259Q-5 251 1 251Z" fill="#0b0c0f" stroke="#262930" stroke-width="1.2"/>
    <rect x="0" y="253" width="78" height="10" rx="4.5" fill="url(#slapShoulderBtn)" stroke="#353942" stroke-width="1"/>
    <line x1="4" y1="254.5" x2="74" y2="254.5" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
    <path d="M4 266H74L68 282Q66 286 60 286H18Q12 286 10 282Z" fill="url(#slapKeyCap)" stroke="#2b2f37" stroke-width="1"/>
  </g>
</defs>

<path d="M128 679Q512 699 898 679L882 717Q880 721 874 722 512 742 148 721 142 720 140 715Z" fill="url(#slapChin)" stroke="#262930" stroke-width="1.5"/>
<path d="M144 686Q512 703 880 686" fill="none" stroke="#07080a" stroke-width="3"/>

<path fill-rule="evenodd" d="M65 255H957C979 255 995 271 995 290L985 570C983 631 955 685 895 691L131 691C75 689 43 641 39 585L28 293C27 273 43 257 65 255Z M241 314H785V616H241Z" fill="url(#slapOuterRim)" stroke="#31353e" stroke-width="1.6"/>
<path fill-rule="evenodd" d="M67 259H955C974 259 989 274 989 291L979 569C977 627 950 679 893 685L133 685C79 683 49 637 45 583L34 294C33 276 47 261 67 259Z M241 314H785V616H241Z" fill="url(#slapCase)"/>
<path d="M67 260H955C973 260 987 273 988 289" fill="none" stroke="#ffffff" stroke-opacity="0.11" stroke-width="1.2"/>

<path d="M55 276H303Q315 276 331 284 339 288 351 288H675Q687 288 701 284 714 278 727 278H969" fill="none" stroke="#090a0d" stroke-width="2.5"/>
<path d="M55 277.5H303Q315 277.5 331 285.5 339 289.5 351 289.5H675Q687 289.5 701 285.5 714 279.5 727 279.5H969" fill="none" stroke="#ffffff" stroke-opacity="0.065" stroke-width="1"/>
<path d="M56 332V574Q58 638 102 666 118 676 134 678H890Q908 676 924 665 964 637 966 572V332" fill="none" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1.2"/>

<path fill-rule="evenodd" d="M237 305H787Q813 305 813 330L808 621Q807 650 777 658 512 678 247 658 217 650 216 621L211 330Q211 305 237 305Z M241 314H785V616H241Z" fill="url(#slapBezelOuter)" stroke="#2b2f37" stroke-width="1.4"/>
<rect x="240" y="313" width="546" height="304" rx="2" fill="none" stroke="#060709" stroke-width="2.2"/>
<path d="M240 618H786" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1"/>
<path d="M222 626Q224 648 249 654 512 673 775 654 800 648 802 626" fill="none" stroke="#ffffff" stroke-opacity="0.065" stroke-width="1.2"/>

<g id="shoulder-buttons">
  <path d="M55 277H193L182 323Q179 331 168 331H55Z" fill="url(#slapShoulderBtn)" stroke="#343841" stroke-width="1.4"/>
  <path d="M57 278.5H190" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
  <path d="M831 278H969V331H856Q845 331 842 323Z" fill="url(#slapShoulderBtn)" stroke="#343841" stroke-width="1.4"/>
  <path d="M834 279.5H967" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
  <g fill="#e2e5ea" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="21" font-weight="700" letter-spacing="1.4" text-anchor="middle">
    <text x="120" y="312">SYS</text>
    <text x="903" y="312">MDL</text>
  </g>
</g>

<g id="left-function-keys">
  <use href="#txKey" transform="translate(93 109)"/>
  <use href="#txKey" transform="translate(93 174)"/>
  <use href="#txKey" transform="translate(93 239)"/>
  <use href="#txKey" transform="translate(93 304)"/>
  <g fill="#a0a5b1" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.7" text-anchor="middle">
    <text x="132" y="389">RTN</text>
    <text x="132" y="454">PAGE&gt;</text>
    <text x="132" y="519">PAGE&lt;</text>
    <text x="132" y="584">TELE</text>
  </g>
</g>

<g id="scroll-roller">
  <path d="M869 384L887 366L905 384Z" fill="#0d0f12" stroke="#24272e" stroke-width="1"/>
  <path d="M869 558L887 576L905 558Z" fill="#0d0f12" stroke="#24272e" stroke-width="1"/>
  <rect x="854" y="384" width="66" height="174" rx="7" fill="url(#slapRollerWell)" stroke="#2b2f37" stroke-width="1.4"/>
  <rect x="860" y="390" width="54" height="162" rx="4" fill="url(#slapRollerBarrel)" stroke="#08090b" stroke-width="1.4"/>
  <rect x="861" y="392" width="52" height="158" rx="3" fill="url(#slapKnurl)"/>
  <rect x="860" y="390" width="54" height="162" rx="4" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>
</g>
</svg>`;

const TX16S_FULL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="92 -64 840 1088">
<defs>
  <linearGradient id="fCase" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1e2025"/>
    <stop offset="0.45" stop-color="#15171b"/>
    <stop offset="1" stop-color="#0d0f12"/>
  </linearGradient>
  <linearGradient id="fRim" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#333740"/>
    <stop offset="0.5" stop-color="#1b1d22"/>
    <stop offset="1" stop-color="#0b0c0f"/>
  </linearGradient>
  <linearGradient id="fAntCyl" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#101216"/>
    <stop offset="0.30" stop-color="#363b45"/>
    <stop offset="0.52" stop-color="#282c34"/>
    <stop offset="0.82" stop-color="#15181d"/>
    <stop offset="1" stop-color="#0c0e11"/>
  </linearGradient>
  <radialGradient id="fAntTip" cx="0.36" cy="0.35" r="0.65">
    <stop offset="0" stop-color="#454b57"/>
    <stop offset="0.55" stop-color="#22262e"/>
    <stop offset="1" stop-color="#0e1014"/>
  </radialGradient>
  <linearGradient id="fBtn" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#17191e"/>
    <stop offset="0.4" stop-color="#2b2e36"/>
    <stop offset="1" stop-color="#131519"/>
  </linearGradient>
  <linearGradient id="fShoulderKey" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#252830"/>
    <stop offset="1" stop-color="#15171c"/>
  </linearGradient>
  <linearGradient id="fGimbalWell" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0a0b0e"/>
    <stop offset="1" stop-color="#16181d"/>
  </linearGradient>
  <linearGradient id="fMetal" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#60656f"/>
    <stop offset="0.45" stop-color="#33363e"/>
    <stop offset="1" stop-color="#1d1f24"/>
  </linearGradient>
  <linearGradient id="fCollar" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8b909a"/>
    <stop offset="0.5" stop-color="#484c56"/>
    <stop offset="1" stop-color="#1e2026"/>
  </linearGradient>
  <linearGradient id="fVolt" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#d4ff3a"/>
    <stop offset="1" stop-color="#34d399"/>
  </linearGradient>
  <g id="fGimbal">
    <circle cx="0" cy="0" r="118" fill="url(#fGimbalWell)" stroke="#2c2f37" stroke-width="3"/>
    <circle cx="0" cy="0" r="102" fill="#0d0f12" stroke="#202329" stroke-width="2"/>
    <circle cx="0" cy="0" r="86" fill="none" stroke="#363a43" stroke-dasharray="3 7" stroke-width="4"/>
    <rect x="-54" y="-36" width="108" height="72" rx="11" fill="url(#fMetal)" stroke="#686d78" stroke-opacity="0.45" stroke-width="1.5"/>
    <rect x="-32" y="-22" width="64" height="44" rx="6" fill="#101216" stroke="#2b2f37" stroke-width="1.5"/>
    <circle cx="0" cy="0" r="26" fill="url(#fVolt)" fill-opacity="0.14" stroke="#34d399" stroke-opacity="0.7" stroke-width="2"/>
    <circle cx="0" cy="0" r="10" fill="#23272f" stroke="#d4ff3a" stroke-opacity="0.85" stroke-width="1.8"/>
  </g>
  <g id="fLeftKey">
    <rect x="0" y="0" width="60" height="24" rx="5" fill="url(#fShoulderKey)" stroke="#31353e" stroke-width="1.4"/>
  </g>
  <g id="fSwitchBase">
    <circle cx="0" cy="0" r="22" fill="#0b0c0f" stroke="#262930" stroke-width="1.8"/>
    <circle cx="0" cy="0" r="13" fill="#131519" stroke="url(#fCollar)" stroke-width="2.4"/>
    <circle cx="0" cy="0" r="7" fill="#090a0d" stroke="#686d78" stroke-width="1.2"/>
  </g>
</defs>

<g id="antenna">
  <rect x="494" y="160" width="38" height="23" rx="2.5" fill="url(#fAntCyl)" stroke="#2b2f38" stroke-width="1.3"/>
  <g stroke="#0a0c0f" stroke-width="1.3" opacity="0.72">
    <line x1="499" y1="162" x2="499" y2="181"/>
    <line x1="503.5" y1="162" x2="503.5" y2="181"/>
    <line x1="508" y1="162" x2="508" y2="181"/>
    <line x1="513" y1="162" x2="513" y2="181"/>
    <line x1="518" y1="162" x2="518" y2="181"/>
    <line x1="522.5" y1="162" x2="522.5" y2="181"/>
    <line x1="527" y1="162" x2="527" y2="181"/>
  </g>
  <rect x="496" y="128" width="34" height="33" rx="3.5" fill="url(#fAntCyl)" stroke="#2d313a" stroke-width="1.3"/>
  <line x1="496.5" y1="160" x2="529.5" y2="160" stroke="#08090c" stroke-width="1.8"/>
  <circle cx="513" cy="130" r="16.5" fill="url(#fAntCyl)" stroke="#2f343e" stroke-width="1.3"/>
  <g transform="translate(513 130) rotate(55)">
    <path d="M-16.5 4 L-16.2 -102 C-16.0 -148 -12.6 -202 -11.6 -258 L-11.4 -303 A11.4 11.4 0 0 1 11.4 -303 L11.6 -258 C12.6 -202 16.0 -148 16.2 -102 L16.5 4 Z" fill="url(#fAntCyl)" stroke="#30353f" stroke-width="1.3"/>
    <circle cx="0" cy="-303" r="10.6" fill="url(#fAntTip)"/>
    <path d="M-16.4 -2 Q0 -5 16.4 -2" fill="none" stroke="#08090c" stroke-width="1.7"/>
    <path d="M-16.2 -102 Q0 -105 16.2 -102" fill="none" stroke="#0a0c0f" stroke-opacity="0.55" stroke-width="1.2"/>
    <path d="M-11.5 -291 Q0 -293.5 11.5 -291" fill="none" stroke="#090a0d" stroke-width="1.6"/>
    <path d="M-11.5 -284 Q0 -286.5 11.5 -284" fill="none" stroke="#090a0d" stroke-width="1.6"/>
    <line x1="-5.2" y1="-8" x2="-3.6" y2="-296" stroke="#ffffff" stroke-opacity="0.15" stroke-width="2.4" stroke-linecap="round"/>
  </g>
</g>

<g id="rear-shoulder-switches">
  <g transform="translate(170 258) rotate(-28)">
    <rect x="-11" y="-10" width="22" height="18" rx="4" fill="url(#fCollar)" stroke="#1e2026" stroke-width="1.2"/>
    <path d="M-9 -6 L-11 -69 Q-11 -76 0 -76 Q11 -76 11 -69 L9 -6 Z" fill="url(#fBtn)" stroke="#393d46" stroke-width="1.5"/>
  </g>
  <g transform="translate(206 247) rotate(-21)">
    <path d="M-9 8 L-10 -46 Q-10 -53 0 -53 Q10 -53 10 -46 L9 8 Z" fill="url(#fBtn)" stroke="#333740" stroke-width="1.4"/>
  </g>
  <g transform="translate(820 247) rotate(21)">
    <path d="M-9 8 L-10 -46 Q-10 -53 0 -53 Q10 -53 10 -46 L9 8 Z" fill="url(#fBtn)" stroke="#333740" stroke-width="1.4"/>
  </g>
  <g transform="translate(856 258) rotate(28)">
    <rect x="-11" y="-10" width="22" height="18" rx="4" fill="url(#fCollar)" stroke="#1e2026" stroke-width="1.2"/>
    <path d="M-9 -6 L-11 -69 Q-11 -76 0 -76 Q11 -76 11 -69 L9 -6 Z" fill="url(#fBtn)" stroke="#393d46" stroke-width="1.5"/>
  </g>
</g>

<path d="M207 954Q513 973 819 954L808 984Q513 1004 218 984Z" fill="#0b0c0f" stroke="#282b32" stroke-width="1.6"/>

<path fill-rule="evenodd" d="M124 388Q124 301 160 269 191 244 350 222L353 201Q353 196 360 195L440 185Q442 179 449 179H577Q584 179 586 185L666 195Q673 196 673 201L676 222Q835 244 866 269 902 301 902 388L891 870Q889 940 850 955 830 965 808 965H218Q196 965 176 955 137 940 135 870Z M293 656H733V902H293Z" fill="url(#fCase)" stroke="url(#fRim)" stroke-width="4"/>
<path d="M150 628H330Q350 628 365 634 375 637 390 637H636Q651 637 661 634 676 628 696 628H876" fill="none" stroke="#282b32" stroke-width="2"/>

<g id="top-rotary-pots">
  <ellipse cx="418" cy="217" rx="26" ry="22" fill="#0a0b0e" stroke="#262930" stroke-width="1.6"/>
  <path d="M394 195 V215 A24 20 0 0 0 442 215 V195 Z" fill="#121418" stroke="#2d3139" stroke-width="1.4"/>
  <ellipse cx="418" cy="195" rx="23" ry="18" fill="#1a1d22" stroke="#454a54" stroke-width="1.8"/>
  <line x1="418" y1="195" x2="406" y2="205" stroke="#cfd3dc" stroke-width="2" stroke-linecap="round"/>

  <ellipse cx="608" cy="217" rx="26" ry="22" fill="#0a0b0e" stroke="#262930" stroke-width="1.6"/>
  <path d="M584 195 V215 A24 20 0 0 0 632 215 V195 Z" fill="#121418" stroke="#2d3139" stroke-width="1.4"/>
  <ellipse cx="608" cy="195" rx="23" ry="18" fill="#1a1d22" stroke="#454a54" stroke-width="1.8"/>
  <line x1="608" y1="195" x2="616" y2="180" stroke="#cfd3dc" stroke-width="2" stroke-linecap="round"/>
</g>

<g id="front-face-switches">
  <g transform="translate(220 281)">
    <use href="#fSwitchBase"/>
    <g transform="rotate(-22)">
      <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
      <path d="M-11 -10 L-13 -64 Q-13 -74 0 -74 Q13 -74 13 -64 L11 -10 Q11 -4 0 -4 Q-11 -4 -11 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.4"/>
    </g>
  </g>
  <g transform="translate(285 264)">
    <use href="#fSwitchBase"/>
    <g transform="rotate(-21)">
      <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
      <path d="M-10 -10 L-13 -92 Q-13 -100 0 -100 Q13 -100 13 -92 L10 -10 Q10 -4 0 -4 Q-10 -4 -10 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.5"/>
    </g>
  </g>
  <g transform="translate(741 264)">
    <use href="#fSwitchBase"/>
    <g transform="rotate(21)">
      <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
      <path d="M-10 -10 L-13 -92 Q-13 -100 0 -100 Q13 -100 13 -92 L10 -10 Q10 -4 0 -4 Q-10 -4 -10 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.5"/>
    </g>
  </g>
  <g transform="translate(806 281)">
    <use href="#fSwitchBase"/>
    <g transform="rotate(22)">
      <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
      <path d="M-11 -10 L-13 -64 Q-13 -74 0 -74 Q13 -74 13 -64 L11 -10 Q11 -4 0 -4 Q-11 -4 -11 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.4"/>
    </g>
  </g>
</g>

<g fill="#7c818c" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="13" font-weight="700" text-anchor="middle">
  <text x="175" y="294">SA</text>
  <text x="332" y="263">SB</text>
  <text x="374" y="215">S1</text>
  <text x="652" y="215">S2</text>
  <text x="694" y="263">SC</text>
  <text x="851" y="294">SD</text>
</g>

<text x="512" y="274" text-anchor="middle" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="25" font-style="italic" font-weight="800" letter-spacing="1.5" fill="#9ca1ab">RADIOMASTER</text>
<rect x="374" y="291" width="38" height="8" rx="4" fill="#d4ff3a" fill-opacity="0.85"/>
<rect x="422" y="291" width="34" height="8" rx="4" fill="#272a31"/>
<rect x="468" y="291" width="34" height="8" rx="4" fill="#272a31"/>
<rect x="514" y="291" width="34" height="8" rx="4" fill="#272a31"/>
<rect x="560" y="291" width="34" height="8" rx="4" fill="#272a31"/>
<rect x="606" y="291" width="34" height="8" rx="4" fill="#272a31"/>

<rect x="444" y="334" width="134" height="70" rx="14" fill="#101216" stroke="#2d3139" stroke-width="2"/>
<text x="511" y="381" text-anchor="middle" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="33" font-weight="800" fill="#e5e7eb">TX16S</text>

<path d="M444 425H577Q583 425 583 432V473L565 487V597Q565 605 557 605H468Q460 605 460 597V487L441 473V432Q441 425 444 425Z" fill="#121418" stroke="#2c2f37" stroke-width="2"/>
<rect x="466" y="461" width="90" height="10" rx="5" fill="#34d399" fill-opacity="0.85"/>
<rect x="500" y="520" width="24" height="78" rx="5" fill="#1d2026" stroke="#454a54" stroke-width="1.6"/>

<use href="#fGimbal" transform="translate(283 444)"/>
<use href="#fGimbal" transform="translate(743 444)"/>

<rect x="280" y="582" width="68" height="18" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
<rect x="675" y="582" width="68" height="18" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
<rect x="415" y="340" width="18" height="58" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
<rect x="590" y="340" width="18" height="58" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
<rect x="415" y="505" width="18" height="62" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
<rect x="590" y="505" width="18" height="62" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>

<path d="M150 630H255L247 662Q244 670 235 670H150Z" fill="url(#fShoulderKey)" stroke="#343841" stroke-width="1.6"/>
<path d="M771 630H877V670H790Q780 670 777 662Z" fill="url(#fShoulderKey)" stroke="#343841" stroke-width="1.6"/>
<text x="200" y="656" text-anchor="middle" fill="#d4d7de" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="18" font-weight="700">SYS</text>
<text x="826" y="656" text-anchor="middle" fill="#d4d7de" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="18" font-weight="700">MDL</text>

<use href="#fLeftKey" transform="translate(168 698)"/>
<use href="#fLeftKey" transform="translate(168 750)"/>
<use href="#fLeftKey" transform="translate(168 802)"/>
<use href="#fLeftKey" transform="translate(168 854)"/>
<rect x="786" y="714" width="50" height="142" rx="7" fill="#101216" stroke="#32363f" stroke-width="1.8"/>

<path fill-rule="evenodd" d="M293 648H731Q752 648 752 670V904Q752 932 725 936 512 948 300 936 273 932 273 904V670Q273 648 293 648Z M293 656H733V902H293Z" fill="#0c0e11" stroke="#30343d" stroke-width="2"/>
</svg>`;

const TX16S_PIP_CSS = `
  #slaprf-tx16s-pip-root,
  #slaprf-tx16s-pip-root * {
    box-sizing: border-box;
    user-select: none;
    -webkit-user-select: none;
  }
  #slaprf-tx16s-pip-root {
    position: fixed;
    inset: 0;
    z-index: 2147483620;
    pointer-events: none;
    font-family: "Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif;
  }
  #slaprf-tx16s-pip-backdrop {
    position: fixed;
    inset: 0;
    background: radial-gradient(circle at 50% 52%, rgba(11, 12, 15, 0.50) 0%, rgba(7, 8, 10, 0.80) 100%);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
    opacity: 0;
    pointer-events: none;
    transition: opacity 420ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-backdrop {
    opacity: 1;
    pointer-events: auto;
    cursor: pointer;
  }

  /* Intrinsic stage matches Companion-style TX16S lower console (980 x 496) */
  #slaprf-tx16s-pip-stage {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 980px;
    height: 496px;
    margin-left: -490px;
    margin-top: -248px;
    transform-origin: 50% 50%;
    pointer-events: auto;
    will-change: transform, opacity;
    transition: transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease;
  }
  /* Expanded Hero Mode: Companion-style screen + side buttons centered cleanly in viewport */
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-stage {
    transform: translate3d(0px, -8px, 0px) scale(1.04);
    opacity: 1;
  }
  /* Docked Corner PiP Mode: full TX16S silhouette + antenna (228 x 277 CSS px) anchored in corner */
  #slaprf-tx16s-pip-root.is-docked[data-corner="bottom-right"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(50vh - 101px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-docked[data-corner="bottom-left"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(-50vw + 136px), calc(50vh - 101px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-docked[data-corner="top-right"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(-50vh + 308px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-hidden #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(50vh - 60px), 0px) scale(0.16);
    opacity: 0;
    pointer-events: none;
  }

  .tx16s-photo-rig {
    position: relative;
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 26px 64px rgba(0, 0, 0, 0.85)) drop-shadow(0 6px 18px rgba(0, 0, 0, 0.6));
  }
  .tx16s-photo-rig.is-buzzing {
    animation: tx16sHapticBuzz 105ms linear 3;
  }
  @keyframes tx16sHapticBuzz {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-2.5px); }
    75% { transform: translateX(2.5px); }
  }

  /* Layer 1: Live 3x Retina 480x272 IPS Canvas seated behind the transparent SVG bezel cutout */
  .tx16s-lcd-backing {
    position: absolute;
    left: 22.24%;
    top: 12.70%;
    width: 55.72%;
    height: 61.29%;
    z-index: 1;
    background: #050608;
    overflow: hidden;
    border-radius: 2px;
  }
  .tx16s-lcd-backing canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* Layer 2a: Expanded Companion-style TX16S lower console SVG */
  .tx16s-svg-console {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 2;
    pointer-events: none;
    opacity: 1;
    transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-svg-console {
    opacity: 0;
  }

  /* Layer 2b: Docked Full TX16S SVG aligned so its 440x246 LCD cutout matches the console LCD 1:1 */
  .tx16s-svg-full {
    position: absolute;
    left: -3.011%;
    top: -165.303%;
    width: 105.974%;
    height: 269.289%;
    z-index: 2;
    pointer-events: none;
    opacity: 0;
    transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-svg-full {
    opacity: 1;
  }

  /* Subtle LCD inner glass depth & reflection */
  .tx16s-lcd-glass-sheen {
    position: absolute;
    left: 22.347%;
    top: 12.903%;
    width: 55.510%;
    height: 60.887%;
    z-index: 3;
    pointer-events: none;
    box-shadow: inset 0 1.5px 4px rgba(0, 0, 0, 0.65), inset 0 0 0 1px rgba(255, 255, 255, 0.04);
    background: linear-gradient(165deg, rgba(255, 255, 255, 0.024) 0%, rgba(255, 255, 255, 0) 36%);
    transition: background 240ms ease;
  }
  /* Docked mini radio: screen appears powered off / standby until expanded */
  #slaprf-tx16s-pip-root.is-docked .tx16s-lcd-glass {
    background: linear-gradient(150deg, #10141c 0%, #07090d 55%, #050609 100%);
    box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  }

  /* Layer 4: Exact 480x272 Touch Hitbox Projection Layer */
  .tx16s-lcd-touch-surface {
    position: absolute;
    left: 22.347%;
    top: 12.903%;
    width: 55.510%;
    height: 60.887%;
    z-index: 4;
    cursor: pointer;
  }
  .tx16s-lcd-touch-surface .etx-hitbox-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox {
    position: absolute;
    pointer-events: auto;
    background: transparent;
    border: 1.5px solid transparent;
    border-radius: 4px;
    padding: 0;
    margin: 0;
    cursor: pointer;
    color: transparent;
    font-size: 0;
    outline: none;
    transition: border-color 90ms ease, background-color 90ms ease;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox:hover,
  .tx16s-lcd-touch-surface .etx-touch-hitbox:focus-visible {
    border-color: transparent;
    background: transparent;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox:active {
    background: rgba(255, 255, 255, 0.08);
  }

  /* Layer 5: Transparent Hotspots Mapped Over TX16S Console Buttons & Scroll Roller */
  .tx16s-real-hotspot {
    position: absolute;
    z-index: 5;
    background: transparent;
    border: 1.5px solid transparent;
    border-radius: 8px;
    padding: 0;
    margin: 0;
    cursor: pointer;
    color: transparent;
    font-size: 0;
    outline: none;
    transition: background-color 100ms ease;
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-real-hotspot {
    pointer-events: none;
  }
  .tx16s-real-hotspot:hover,
  .tx16s-real-hotspot:focus-visible {
    border-color: transparent;
    background: transparent;
    box-shadow: none;
  }
  .tx16s-real-hotspot:active {
    background: rgba(255, 255, 255, 0.10);
  }

  /* Docked Click-to-Enlarge Shield Wrapping Full Docked TX16S Silhouette & Counter-Scaled Label Pill */
  .tx16s-pip-dock-shield {
    position: absolute;
    left: -42px;
    top: -832px;
    width: 1064px;
    height: 1362px;
    border-radius: 56px;
    border: 4px solid transparent;
    background: transparent;
    cursor: pointer;
    z-index: 40;
    padding: 0;
    margin: 0;
    outline: none;
    transition: border-color 180ms ease, box-shadow 180ms ease, opacity 220ms ease;
  }
  #slaprf-tx16s-pip-root.is-expanded .tx16s-pip-dock-shield,
  #slaprf-tx16s-pip-root.is-hidden .tx16s-pip-dock-shield {
    opacity: 0;
    pointer-events: none;
  }
  .tx16s-pip-dock-shield:hover,
  .tx16s-pip-dock-shield:focus-visible {
    border-color: rgba(212, 255, 58, 0.75);
    box-shadow: 0 0 0 8px rgba(212, 255, 58, 0.14);
  }
  .tx16s-pip-dock-badge {
    position: absolute;
    left: 50%;
    bottom: -46px;
    transform: translateX(-50%) scale(4.545);
    transform-origin: 50% 100%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 25px;
    padding: 0 11px;
    border-radius: 999px;
    background: rgba(15, 17, 22, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65);
    color: #ecedef;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: -0.01em;
    white-space: nowrap;
    pointer-events: none;
    transition: border-color 160ms ease;
  }
  .tx16s-pip-dock-shield:hover .tx16s-pip-dock-badge {
    border-color: rgba(212, 255, 58, 0.68);
  }
  .tx16s-pip-live-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 999px;
    background: #34d399;
    box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.18);
    flex-shrink: 0;
  }
  .tx16s-pip-live-dot.is-down {
    background: #fbbf24;
    box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.18);
  }
  .tx16s-pip-expand-glyph {
    color: #d4ff3a;
    font-size: 11.5px;
    margin-left: 2px;
  }

  /* Expanded Top-Right Floating HUD Controls (CH5 Arm Switch Pill + Dock Radio Pill) */
  #slaprf-tx16s-pip-hud {
    position: fixed;
    top: 18px;
    right: 22px;
    z-index: 2147483625;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    opacity: 0;
    pointer-events: none;
    transform: translateY(-6px);
    transition: opacity 260ms ease, transform 260ms ease;
  }
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-hud {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(0);
  }
  .tx16s-hud-pill {
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(16, 19, 25, 0.94);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    color: #ecedef;
    font-family: inherit;
    font-size: 12px;
    font-weight: 650;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
  }
  .tx16s-hud-pill:hover {
    background: rgba(24, 28, 36, 0.98);
    border-color: rgba(255, 255, 255, 0.34);
  }
  .tx16s-hud-pill.is-arm-pill.is-armed {
    border-color: rgba(251, 191, 36, 0.72);
    background: rgba(42, 31, 14, 0.94);
    color: #fbbf24;
  }
  .tx16s-hud-pill.is-dock-pill {
    border-color: rgba(212, 255, 58, 0.45);
  }
  .tx16s-hud-pill.is-dock-pill:hover {
    border-color: #d4ff3a;
  }
  .tx16s-hud-pill.is-dock-pill svg {
    color: #d4ff3a;
  }
`;

export async function mountTx16sPipOverlay(deps: PipOverlayDeps, rawCfg?: PipOverlayConfig): Promise<Record<string, any>> {
  const { state, effectiveSlaprfUrl, bindCanvasEvents, updateHitboxesDom } = deps;
  state.pipActive = true;
  const cfg = rawCfg || {};
  if (Array.isArray(cfg.scripts) && cfg.scripts.length > 0) {
    state.scripts = cfg.scripts;
  } else if (!state.scripts || state.scripts.length === 0) {
    const scriptsUrl = cfg.scriptsUrl || "/api/scripts";
    const scrRes = await fetch(scriptsUrl, { cache: "no-store" });
    if (scrRes.ok) {
      const data = await scrRes.json();
      state.scripts = data.scripts || [];
      state.modules = data.modules || {};
    }
  }
  await preloadModuleBitmaps(state.modules);

  const slot = state.slots.A;
  if (cfg.script) slot.scriptName = String(cfg.script);
  slot.formFactor = cfg.formFactor || "tx16s_color";
  if (cfg.uidHex) slot.uidHex = String(cfg.uidHex).replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (cfg.label) slot.label = String(cfg.label);
  else if (!cfg.label && (!slot.label || slot.label.startsWith("Handset A"))) {
    const found = state.scripts.find((s) => s.name === slot.scriptName);
    slot.label = found ? `TX16S · ${found.title.replace(/^SlapRF:\s*/i, "")}` : "TX16S · EdgeTX";
  }
  if (typeof cfg.linkOffline === "boolean") slot.linkOffline = cfg.linkOffline;
  if (typeof cfg.authRequired === "boolean") slot.authRequired = cfg.authRequired;
  if (typeof cfg.ch5Armed === "boolean") slot.ch5Armed = cfg.ch5Armed;
  if (typeof cfg.soundMuted === "boolean") state.soundMuted = cfg.soundMuted;
  else state.soundMuted = false;
  if (typeof cfg.targetUrl === "string") state.targetUrl = cfg.targetUrl;

  let corner = String(cfg.corner || state.pipCorner || "bottom-right").toLowerCase();
  if (corner !== "bottom-left" && corner !== "top-right" && corner !== "bottom-right") {
    corner = "bottom-right";
  }
  let mode = String(cfg.initialState || state.pipInitialState || "docked").toLowerCase();
  if (mode !== "expanded" && mode !== "hidden" && mode !== "docked") {
    mode = "docked";
  }

  let styleEl = document.getElementById("slaprf-tx16s-pip-style");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "slaprf-tx16s-pip-style";
    styleEl.textContent = TX16S_PIP_CSS;
    document.head.appendChild(styleEl);
  }

  const existing = document.getElementById("slaprf-tx16s-pip-root");
  if (existing) {
    slot.vm?.dispose();
    slot.vm = null;
    existing.remove();
  }

  const root = document.createElement("div");
  root.id = "slaprf-tx16s-pip-root";
  root.dataset.corner = corner;
  root.className = mode === "expanded" ? "is-expanded" : mode === "hidden" ? "is-hidden" : "is-docked";

  const armed = Boolean(slot.ch5Armed);
  const offline = Boolean(slot.linkOffline);
  const hideSimHud = Boolean(cfg.hideSimHud);
  const qBootHome = new URLSearchParams(window.location.search).get("boot") === "home";
  const bootToHome = typeof cfg.bootToHome === "boolean" ? cfg.bootToHome : qBootHome;

  root.innerHTML = `
    <div id="slaprf-tx16s-pip-backdrop" data-testid="etx-pip-backdrop"></div>

    <div id="slaprf-tx16s-pip-hud" ${hideSimHud ? 'style="display:none"' : ""}>
      <button type="button" class="tx16s-hud-pill is-arm-pill ${armed ? "is-armed" : ""}" data-testid="etx-A-arm" data-pip-hw="arm" aria-label="Toggle TX16S Arm Switch (CH5 Quad Arm)">
        <span class="tx16s-pip-live-dot" style="background:${armed ? "#fbbf24" : "#64748b"};box-shadow:${armed ? "0 0 0 3px rgba(251,191,36,0.22)" : "none"}"></span>
        <span data-pip-arm-text>SF Switch · CH5 ${armed ? "ARMED" : "SAFE"}</span>
      </button>
      <button type="button" class="tx16s-hud-pill is-dock-pill" data-testid="etx-pip-minimize" aria-label="Minimize TX16S radio to corner">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
        <span>Dock Radio</span>
      </button>
    </div>

    <div id="slaprf-tx16s-pip-stage" data-testid="etx-pip-stage">
      <button type="button" class="tx16s-pip-dock-shield" data-testid="etx-pip-expand" aria-label="Click to enlarge TX16S radio">
        <span class="tx16s-pip-dock-badge">
          <span class="tx16s-pip-live-dot ${offline ? "is-down" : ""}" data-pip-dock-dot></span>
          <span data-pip-dock-label>${esc(slot.label)}</span>
          <span class="tx16s-pip-expand-glyph">&#x2922;</span>
        </span>
      </button>

      <div class="tx16s-photo-rig" data-bezel="A" data-testid="etx-A-bezel">
        <div class="tx16s-lcd-backing">
          <canvas data-testid="etx-A-canvas" data-canvas="A"></canvas>
        </div>

        <div class="tx16s-svg-console" aria-hidden="true">${TX16S_CONSOLE_SVG}</div>
        <div class="tx16s-svg-full" aria-hidden="true">${TX16S_FULL_SVG}</div>

        <div class="tx16s-lcd-glass-sheen"></div>

        <div class="tx16s-lcd-touch-surface" data-pip-touch-surface="A">
          <div class="etx-hitbox-layer" data-hitlayer="A"></div>
        </div>

        <!-- TX16S Console Hardware Button & Scroll Roller Hotspots -->
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-sys" data-pip-hw="sys" aria-label="SYS Key" style="left:3.37%;top:5.44%;width:14.08%;height:10.89%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-exit" data-pip-hw="exit" aria-label="RTN (Return / Back)" style="left:6.73%;top:22.18%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-next-page" data-pip-hw="next_page" aria-label="PAGE > (Next Page)" style="left:6.73%;top:35.28%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-prev-page" data-pip-hw="prev_page" aria-label="PAGE < (Previous Page)" style="left:6.73%;top:48.39%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-link" data-pip-hw="link" aria-label="TELE (Toggle Simulated Wi-Fi Link)" style="left:6.73%;top:61.49%;width:9.18%;height:8.47%"></button>

        <button type="button" class="tx16s-real-hotspot" data-pip-hw="next_page" aria-label="MDL Key" style="left:82.55%;top:5.65%;width:14.08%;height:10.89%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-prev" data-pip-hw="prev" aria-label="Scroll Roller Left" style="left:81.4%;top:27.02%;width:4.5%;height:35.08%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-enter" data-pip-hw="enter" aria-label="Scroll Roller Press (ENTER)" style="left:85.9%;top:27.02%;width:4.7%;height:35.08%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-next" data-pip-hw="next" aria-label="Scroll Roller Right" style="left:90.6%;top:27.02%;width:4.5%;height:35.08%"></button>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  const syncArmVisuals = (isArmed) => {
    slot.ch5Armed = Boolean(isArmed);
    const pill = root.querySelector(".is-arm-pill");
    if (pill) {
      pill.classList.toggle("is-armed", slot.ch5Armed);
      const dot = pill.querySelector(".tx16s-pip-live-dot");
      if (dot) {
        dot.style.background = slot.ch5Armed ? "#fbbf24" : "#64748b";
        dot.style.boxShadow = slot.ch5Armed ? "0 0 0 3px rgba(251,191,36,0.22)" : "none";
      }
    }
    const sfTxt = root.querySelector("[data-pip-arm-text]");
    if (sfTxt) sfTxt.textContent = `SF Switch · CH5 ${slot.ch5Armed ? "ARMED" : "SAFE"}`;
  };

  const syncLinkVisuals = (isOff) => {
    slot.linkOffline = Boolean(isOff);
    root.querySelectorAll("[data-pip-dock-dot]").forEach((d) => d.classList.toggle("is-down", slot.linkOffline));
  };

  const setExpandedState = (nextState) => {
    mode = nextState;
    root.classList.toggle("is-expanded", mode === "expanded");
    root.classList.toggle("is-docked", mode === "docked");
    root.classList.toggle("is-hidden", mode === "hidden");
  };

  const asset = state.scripts.find((s) => s.name === slot.scriptName) || state.scripts[0];
  const canvas = root.querySelector("canvas[data-canvas='A']");
  const touchSurface = root.querySelector("[data-pip-touch-surface='A']");
  if (asset && canvas) {
    const vm = new VirtualEdgeTXHandsetVM({
      uidHex: slot.uidHex,
      formFactor: "tx16s_color",
      soundMuted: state.soundMuted,
      ch5Armed: slot.ch5Armed,
      linkOffline: slot.linkOffline,
    onApModeChanged: (apOn) => {
      const btn = document.querySelector(`[data-testid="etx-${slot.id}-bp-ap"]`);
      if (btn) {
        btn.classList.toggle("is-armed", Boolean(apOn));
        const dot = btn.querySelector(".dot");
        if (dot) {
          dot.classList.toggle("is-live", Boolean(apOn));
          dot.classList.toggle("is-hollow", !apOn);
          dot.setAttribute("style", apOn ? "--c:var(--warn)" : "");
        }
        const sp = btn.querySelector("span:last-child");
        if (sp) sp.textContent = apOn ? "HOTSPOT ON" : "HOTSPOT";
      }
    },
      authRequired: Boolean(slot.authRequired),
      bootToHome,
      modelName: cfg.modelName || "65MM WHOOP",
      availableScripts: state.scripts,
      initialScriptName: asset.name,
      onScriptSelected: (picked) => {
        slot.scriptName = picked.name;
      },
      paused: false,
      minBackingScale: 3,
      fluidCssSize: true,
      getTargetHeader: () => state.targetUrl.trim(),
      getModules: () => state.modules,
      onStatsChanged: () => {},
      onHitboxesChanged: (hbs) => updateHitboxesDom("A", hbs),
      onLinkStateChanged: (isOff) => syncLinkVisuals(isOff),
    });
    slot.vm = vm;
    vm.attachCanvas(canvas);
    bindCanvasEvents(touchSurface || canvas, "A", canvas);
    vm.loadScript(asset.source);
    root.dataset.vmReady = "1";
  }

  root.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;

    if (t.id === "slaprf-tx16s-pip-backdrop" || t.closest("[data-testid='etx-pip-minimize']")) {
      setExpandedState("docked");
      return;
    }
    if (t.closest("[data-testid='etx-pip-expand']")) {
      setExpandedState("expanded");
      return;
    }

    const hitBtn = t.closest("[data-etx-hit]");
    if (hitBtn) {
      const vm = slot.vm;
      if (!vm) return;
      const cx = Number(hitBtn.dataset.etxCx);
      const cy = Number(hitBtn.dataset.etxCy);
      vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, { x: cx, y: cy });
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, { x: cx, y: cy });
      hitBtn.blur();
      return;
    }

    const hwBtn = t.closest("[data-pip-hw]");
    if (hwBtn) {
      const vm = slot.vm;
      hwBtn.blur();
      if (!vm) return;
      const hw = hwBtn.getAttribute("data-pip-hw");
      if (hw === "sys") vm.pressSysKey();
      else if (hw === "prev") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
      else if (hw === "next") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
      else if (hw === "enter") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
      else if (hw === "exit") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_EXIT);
      else if (hw === "next_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT_PAGE);
      else if (hw === "prev_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV_PAGE);
      else if (hw === "arm") {
        vm.ch5Armed = !vm.ch5Armed;
        syncArmVisuals(vm.ch5Armed);
        vm.scheduleImmediateStep();
      } else if (hw === "link") {
        vm.setLinkOffline(!Boolean(vm.linkOffline));
        syncLinkVisuals(vm.linkOffline);
      }
    }
  });

  const controller = {
    expand: () => setExpandedState("expanded"),
    dock: () => setExpandedState("docked"),
    hide: () => setExpandedState("hidden"),
    isExpanded: () => mode === "expanded",
    setCorner: (nextCorner) => {
      if (nextCorner === "bottom-left" || nextCorner === "top-right" || nextCorner === "bottom-right") {
        corner = nextCorner;
        root.dataset.corner = corner;
      }
    },
    setArmed: (armBool) => {
      if (!slot.vm) return;
      slot.vm.ch5Armed = Boolean(armBool);
      syncArmVisuals(slot.vm.ch5Armed);
      slot.vm.scheduleImmediateStep();
    },
    setOffline: (offBool) => {
      if (!slot.vm) return;
      slot.vm.setLinkOffline(Boolean(offBool));
      syncLinkVisuals(slot.vm.linkOffline);
    },
    configure: async (nextCfg) => {
      await mountTx16sPipOverlay({
        ...cfg,
        corner,
        initialState: mode,
        ...nextCfg,
      });
    },
  };
  window.__slaprfRadioOverlay = controller;
  return controller;
}

