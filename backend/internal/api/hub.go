package api

import "sync"

// hub แจ้งทุกจอที่เปิดอยู่ว่ามีการเปลี่ยนแปลง แต่ละจอจะได้ snapshot ล่าสุดเสมอ
type hub struct {
	mu   sync.Mutex
	subs map[chan struct{}]struct{}
}

func newHub() *hub { return &hub{subs: map[chan struct{}]struct{}{}} }

func (h *hub) subscribe() (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.subs, ch)
		h.mu.Unlock()
	}
}

func (h *hub) notify() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- struct{}{}:
		default: // มีสัญญาณค้างอยู่แล้ว จอนั้นจะอ่าน snapshot ล่าสุดเอง
		}
	}
}
