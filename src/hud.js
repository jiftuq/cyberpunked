const $ = (id) => document.getElementById(id);
const whole = new Intl.NumberFormat('en');
const KEY = 'cyberpunked.best';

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

  let best = 0;
  try { best = Number(localStorage.getItem(KEY)) || 0; } catch { /* private window */ }
  const showBest = () => { document.querySelector('[data-best]').textContent = best ? `Best ${whole.format(best)}` : ''; };
  showBest();

  return {
    state(name) { document.body.dataset.state = name; },
    update(run) {
      text('score', whole.format(Math.floor(run.score)));
      text('speed', whole.format(Math.round(run.flight.speed * 7.2)));
      text('combo-n', `x${run.combo}`);
      set('combo', run.combo > 1, (v) => $('combo').classList.toggle('on', v));
      bar('combo-left', run.comboFraction);
      bar('tank', run.charge);
      set('lit', run.boosting, (v) => tank.classList.toggle('lit', v));
      set('hull', run.hull, (n) => {
        plates.forEach((p, i) => p.classList.toggle('gone', i >= n));
        hull.classList.toggle('last', n === 1);
      });
    },
    call(message, tone) {
      call.textContent = message;
      call.dataset.tone = tone;
      call.classList.remove('pop');
      void call.offsetWidth;
      call.classList.add('pop');
    },
    results(run, ended) {
      const score = Math.floor(run.score);
      const record = score > best;
      if (record) {
        best = score;
        try { localStorage.setItem(KEY, String(best)); } catch { /* private window */ }
        showBest();
      }
      $('over-title').textContent = ended ? 'Run ended' : 'Hull lost';
      $('final').textContent = whole.format(score);
      $('final-note').textContent = record ? 'New best' : `Best ${whole.format(best)}`;
      $('t-distance').textContent = `${(run.flight.d / 1000).toFixed(1)} km`;
      $('t-near').textContent = whole.format(run.near);
      $('t-cells').textContent = whole.format(run.cells);
      $('t-combo').textContent = `x${run.topCombo}`;
    },
    muted(v) {
      $('mute').textContent = v ? 'Sound off' : 'Sound on';
      $('mute').setAttribute('aria-pressed', String(v));
    },
  };
}
