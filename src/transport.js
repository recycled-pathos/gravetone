// Beat clock. Everything musical in the game is expressed in beats and resolved here.
export class Transport {
  constructor(bpm = 88) { this.segs = [{ beat: 0, time: 0, bpm }]; }
  start(time) { this.segs = [{ beat: 0, time, bpm: this.segs[this.segs.length - 1].bpm }]; }
  _segB(b) { let s = this.segs[0]; for (const x of this.segs) if (x.beat <= b) s = x; return s; }
  _segT(t) { let s = this.segs[0]; for (const x of this.segs) if (x.time <= t) s = x; return s; }
  beatToTime(b) { const s = this._segB(b); return s.time + (b - s.beat) * 60 / s.bpm; }
  timeToBeat(t) { const s = this._segT(t); return s.beat + (t - s.time) * s.bpm / 60; }
  // tempo change at a (future) beat; call with a bar line at least 1 bar ahead
  setBpmAt(beat, bpm) { const time = this.beatToTime(beat); this.segs = this.segs.filter(s => s.beat < beat); this.segs.push({ beat, time, bpm }); }
  bpmAt(b) { return this._segB(b).bpm; }
}
