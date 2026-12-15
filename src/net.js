// 중계 서버 연결(멀티플레이 설계 1.7, 4.2). 브라우저 WebSocket을 감싼다. 대기실 메시지는 JSON 글, 원정 중 턴은 이진이다.
// 끊기면 onClose를 부른다(다시 붙기는 coop_client가 정한다).

// 기본 주소는 같은 출처의 /mp/ws 다. 질의 relay=ws://... 로 바꿀 수 있다(로컬 시험용).
export function relayUrl(params) {
  const q = params && params.get('relay');
  if (q && /^wss?:\/\//.test(q)) return q;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/mp/ws`;
}

// handlers: { onOpen(), onJson(msg), onBin(ArrayBuffer), onClose(code) }
export function createNet(url, handlers) {
  let ws = null;
  let open = false;
  const net = {
    get open() { return open; },
    sentBytes: 0,
    recvBytes: 0,
    connect() {
      if (ws !== null) return;
      ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { open = true; if (handlers.onOpen) handlers.onOpen(); };
      ws.onmessage = (e) => {
        if (typeof e.data === 'string') {
          net.recvBytes += e.data.length;
          let msg = null;
          try { msg = JSON.parse(e.data); } catch { return; }
          if (msg && handlers.onJson) handlers.onJson(msg);
        } else {
          net.recvBytes += e.data.byteLength;
          if (handlers.onBin) handlers.onBin(e.data);
        }
      };
      ws.onclose = (e) => {
        open = false;
        ws = null;
        if (handlers.onClose) handlers.onClose(e.code);
      };
      ws.onerror = () => { /* onclose가 뒤따른다 */ };
    },
    json(obj) {
      if (!open) return false;
      const s = JSON.stringify(obj);
      net.sentBytes += s.length;
      ws.send(s);
      return true;
    },
    bin(buf) {
      if (!open) return false;
      net.sentBytes += buf.byteLength;
      ws.send(buf);
      return true;
    },
    close() {
      if (ws === null) return;
      const w = ws;
      ws = null;
      open = false;
      w.onclose = null;
      try { w.close(1000); } catch { /* 이미 닫힘 */ }
    },
  };
  return net;
}
