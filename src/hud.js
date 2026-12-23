const $ = (id) => document.getElementById(id);
const whole = new Intl.NumberFormat('en');
const KEY = 'cyberpunked.credits';
export const VIEWS = ['chase', 'aerial', 'nose'];
const far = (m) => (m >= 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

export function createHud() {
  const last = new Map();
  /** Touches the page only when a value changed. */
  const set = (key, value, apply) => {
    if (last.get(key) === value) return;
    last.set(key, value);
    apply(value);
  };
  const text = (id, v) => set(id, v, () => { $(id).textContent = v; });
  const bar = (id, v) => set(id, Math.round(v * 200) / 200, (n) => { $(id).style.transform = `scaleX(${n})`; });
  const plates = [...document.querySelectorAll('.hull i')];
  const hull = document.querySelector('.hull');
  const tank = document.querySelector('.tank');
  const call = $('call');
  const marks = [...document.querySelectorAll('.mark')].map((el) => ({ el, label: el.querySelector('b'), arrow: el.querySelector('i') }));

  let best = 0;
  try { best = Number(localStorage.getItem(KEY)) || 0; } catch { /* private window */ }
  const showBest = () => { document.querySelector('[data-best]').textContent = best ? `Best flight ${whole.format(best)} credits` : ''; };
  showBest();

  return {
    state(name) { document.body.dataset.state = name; },
    view(name) { $('view-mode').textContent = `View: ${name}`; },
    update(run) {
      const f = run.flight;
      text('score', whole.format(run.credits));
      text('speed', whole.format(Math.round(f.speed * 3.6 / 5) * 5));
      text('altitude', whole.format(Math.round(f.y)));
      const { job } = run;
      text('job', job ? `Deliver to the teal beacon, ${Math.ceil(job.left)} s` : 'Fly to an amber beacon for a job');
      set('hurry', Boolean(job && job.left < 8), (v) => $('job').classList.toggle('hurry', v));
      set('streak', run.streak, (n) => { $('streak').textContent = n ? `x${run.multiplier} pay` : ''; });
      bar('tank', run.charge);
      set('lit', run.boosting, (v) => tank.classList.toggle('lit', v));
      set('hull', run.hull, (n) => {
        plates.forEach((p, i) => p.classList.toggle('gone', i >= n));
        hull.classList.toggle('last', n === 1);
      });
    },
    /** @param list where each goal is on screen: { x, y } in 0..1, off (outside the view), angle, m */
    marks(list, dropping) {
      marks.forEach((k, i) => {
        const t = list[i];
        set(`mark${i}`, Boolean(t), (v) => { k.el.hidden = !v; });
        if (!t) return;
        k.el.style.transform = `translate(${(t.x * innerWidth).toFixed(1)}px, ${(t.y * innerHeight).toFixed(1)}px)`;
        set(`label${i}`, far(t.m), (v) => { k.label.textContent = v; });
        set(`off${i}`, t.off, (v) => k.el.classList.toggle('off', v));
        set(`drop${i}`, dropping, (v) => k.el.classList.toggle('drop', v));
        if (t.off) k.arrow.style.transform = `rotate(${t.angle.toFixed(2)}rad)`;
      });
    },
    call(message, tone) {
      call.textContent = message;
      call.dataset.tone = tone;
      call.classList.remove('pop');
      void call.offsetWidth;
      call.classList.add('pop');
    },
    results(run) {
      const score = run.credits;
      const record = score > best;
      if (record) {
        best = score;
        try { localStorage.setItem(KEY, String(best)); } catch { /* private window */ }
        showBest();
      }
      $('final').textContent = whole.format(score);
      $('final-note').textContent = record ? 'credits, your best flight yet' : best ? `credits. Best flight ${whole.format(best)}` : 'credits';
      $('t-jobs').textContent = whole.format(run.delivered);
      $('t-near').textContent = whole.format(run.near);
      $('t-distance').textContent = `${((run.flight.travelled - run.from) / 1000).toFixed(1)} km`;
      $('t-peak').textContent = `${whole.format(Math.round(run.peak))} m`;
    },
    muted(v) {
      $('mute').textContent = v ? 'Sound off' : 'Sound on';
      $('mute').setAttribute('aria-pressed', String(v));
    },
  };
}
