// 房间语音：浏览器之间直接连（WebRTC），Supabase Realtime 只负责牵线。
// 谁能听到由「说话的人」这一端决定：只把声音发给当前频道里该听的人，
// 所以夜里狼人的声音根本不会发到村民的浏览器。
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

export function createVoice({ sb, room, uid, getAudience, onUpdate }) {
  // 一个账号可能开着几台设备，所以按「账号~随机号」区分每台设备
  const self = `${uid}~${Math.random().toString(36).slice(2, 8)}`;
  const uidOf = (id) => id.split('~')[0];
  const peers = new Map();       // 对方设备 -> { pc, sender, audio, analyser, initiator, queue }
  let stream = null, track = null, micOn = false, closed = false, needGesture = false, present = new Set();
  let ctx = null, localAnalyser = null, levelTimer = null;
  const speaking = new Set();

  const audioCtx = () => {
    if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; ctx = C ? new C() : null; }
    return ctx;
  };
  const analyserFor = (s) => {
    const c = audioCtx();
    if (!c) return null;
    try {
      const a = c.createAnalyser();
      a.fftSize = 512;
      c.createMediaStreamSource(s).connect(a);
      return a;
    } catch { return null; }
  };
  const level = (a) => {
    if (!a) return 0;
    const buf = new Uint8Array(a.fftSize);
    a.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
    return Math.sqrt(sum / buf.length);
  };
  const status = () => {
    const aud = getAudience();
    return { micOn, canTalk: !!aud.channel, channel: aud.channel, speaking: new Set(speaking), needGesture, connected: present.size };
  };
  const emit = () => { if (!closed) onUpdate?.(status()); };

  const ch = sb.channel('lls-voice-' + room, { config: { broadcast: { self: false }, presence: { key: self } } });
  const send = (to, kind, data) => ch.send({ type: 'broadcast', event: 'sig', payload: { from: self, to, kind, data } });

  function closePeer(id) {
    const p = peers.get(id);
    if (!p) return;
    try { p.pc.close(); } catch { /* 已关闭 */ }
    p.audio?.remove();
    peers.delete(id);
    speaking.delete(uidOf(id));
  }

  function makePeer(id, initiator) {
    closePeer(id);
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const p = { pc, sender: null, audio: null, analyser: null, initiator, queue: [] };
    peers.set(id, p);
    pc.onicecandidate = (e) => { if (e.candidate) send(id, 'ice', e.candidate.toJSON()); };
    pc.ontrack = (e) => {
      const s = e.streams[0] || new MediaStream([e.track]);
      if (!p.audio) {
        p.audio = document.createElement('audio');
        p.audio.autoplay = true;
        p.audio.playsInline = true;
        p.audio.style.display = 'none';
        document.body.appendChild(p.audio);
      }
      p.audio.srcObject = s;
      p.audio.play().catch(() => { needGesture = true; emit(); });
      p.analyser = analyserFor(s);
    };
    pc.onconnectionstatechange = () => {
      if (closed) return;
      if (pc.connectionState === 'failed') {
        closePeer(id);
        if (initiator) setTimeout(() => { if (!closed && present.has(id)) connect(id); }, 3000);
      }
    };
    return p;
  }

  async function connect(id) {
    const p = makePeer(id, true);
    const tr = p.pc.addTransceiver('audio', { direction: 'sendrecv' });
    p.sender = tr.sender;
    applyGate();
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    send(id, 'offer', p.pc.localDescription.toJSON());
  }

  async function onSignal({ from, to, kind, data }) {
    if (closed || to !== self || from === self) return;
    if (kind === 'offer') {
      const p = makePeer(from, false);
      await p.pc.setRemoteDescription(data);
      const tr = p.pc.getTransceivers()[0];
      if (tr) { tr.direction = 'sendrecv'; p.sender = tr.sender; }
      applyGate();
      const ans = await p.pc.createAnswer();
      await p.pc.setLocalDescription(ans);
      send(from, 'answer', p.pc.localDescription.toJSON());
      for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    } else if (kind === 'answer') {
      const p = peers.get(from);
      if (p && p.pc.signalingState === 'have-local-offer') {
        await p.pc.setRemoteDescription(data);
        for (const c of p.queue.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      }
    } else if (kind === 'ice') {
      const p = peers.get(from);
      if (!p) return;
      if (p.pc.remoteDescription) await p.pc.addIceCandidate(data).catch(() => {});
      else p.queue.push(data);
    }
  }

  // 按当前频道决定把麦克风发给谁
  function applyGate() {
    const aud = getAudience();
    if (micOn && !aud.channel) { setMic(false); return; }
    for (const [id, p] of peers) {
      if (!p.sender) continue;
      const want = micOn && aud.channel && aud.targets.has(uidOf(id)) ? track : null;
      if (p.sender.track !== want) p.sender.replaceTrack(want).catch(() => {});
    }
  }

  async function setMic(on) {
    if (on) {
      if (!getAudience().channel) return status();
      if (!stream) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        track = stream.getAudioTracks()[0];
        localAnalyser = analyserFor(stream);
      }
      micOn = true;
      audioCtx()?.resume?.();
    } else {
      micOn = false;
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; track = null; localAnalyser = null; }
    }
    applyGate();
    emit();
    return status();
  }

  // 浏览器要求用户点一下才能出声
  function unlock() {
    audioCtx()?.resume?.();
    needGesture = false;
    for (const p of peers.values()) p.audio?.play().catch(() => { needGesture = true; });
    emit();
  }
  const onGesture = () => { if (ctx?.state === 'suspended' || needGesture) unlock(); };
  document.addEventListener('pointerdown', onGesture);

  ch.on('broadcast', { event: 'sig' }, ({ payload }) => { onSignal(payload).catch(() => {}); });
  ch.on('presence', { event: 'sync' }, () => {
    present = new Set(Object.keys(ch.presenceState()).filter((k) => k !== self));
    for (const id of present) if (!peers.has(id) && self < id) connect(id).catch(() => {});
    for (const id of [...peers.keys()]) if (!present.has(id)) closePeer(id);
    emit();
  });
  ch.subscribe((s) => { if (s === 'SUBSCRIBED') ch.track({ at: Date.now() }); });

  // 谁在说话：只看自己真正收到的声音，所以夜里村民看不到狼人在说话
  levelTimer = setInterval(() => {
    const before = [...speaking].sort().join();
    speaking.clear();
    for (const [id, p] of peers) if (level(p.analyser) > 0.02) speaking.add(uidOf(id));
    if (micOn && getAudience().channel && level(localAnalyser) > 0.02) speaking.add(uid);
    if ([...speaking].sort().join() !== before) emit();
  }, 200);

  return {
    setMic,
    toggle: () => setMic(!micOn),
    refresh: () => { applyGate(); emit(); },
    unlock,
    status,
    // 每个对方发过来的音频字节数（排查问题用）
    async stats() {
      const out = {};
      for (const [id, p] of peers) {
        let bytes = 0;
        (await p.pc.getStats()).forEach((r) => { if (r.type === 'inbound-rtp' && r.kind === 'audio') bytes += r.bytesReceived || 0; });
        out[id] = bytes;
      }
      return out;
    },
    destroy() {
      closed = true;
      clearInterval(levelTimer);
      document.removeEventListener('pointerdown', onGesture);
      for (const id of [...peers.keys()]) closePeer(id);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      try { ch.untrack?.(); } catch { /* 忽略 */ }
      sb.removeChannel(ch);
      ctx?.close?.();
    },
  };
}
