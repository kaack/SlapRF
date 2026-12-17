package portable

import (
	"net/http"

	"slaprf/internal/slaprf"
)

func (s *Server) bleMgrFor(r *http.Request) *slaprf.Manager {
	if s.wantRefManager(r) && s.refBleMgr != nil {
		return s.refBleMgr
	}
	return s.bleMgr
}

func (s *Server) handleBluetoothPorts(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFPorts(w, r, s.bleMgrFor(r), false)
}

func (s *Server) handleBluetoothStatus(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFStatus(w, r, s.bleMgrFor(r))
}

func (s *Server) handleBluetoothConnect(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFConnect(w, r, s.bleMgrFor(r), "/v1/slaprf/bluetooth")
}

func (s *Server) handleBluetoothDisconnectSlot(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFDisconnectSlot(w, r, s.bleMgrFor(r))
}

func (s *Server) handleBluetoothDisconnectAll(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFDisconnectAll(w, r, s.bleMgrFor(r))
}

func (s *Server) handleBluetoothCommand(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFCommand(w, r, s.bleMgrFor(r))
}

func (s *Server) handleBluetoothWS(w http.ResponseWriter, r *http.Request) {
	s.serveSlapRFWS(w, r, s.bleMgrFor(r))
}
