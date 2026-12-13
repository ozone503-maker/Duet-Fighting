// HUD: health bars with a trailing damage chunk, round pips, timer, banners and pop text.
import { $ } from './util.js';

export class Hud {
  constructor() {
    this.el = $('hud');
    this.hp = [$('hp0'), $('hp1')]; this.trail = [$('tr0'), $('tr1')]; this.trailV = [100, 100];
    this.names = [$('nm0'), $('nm1')]; this.pips = [$('pip0'), $('pip1')];
    this.timer = $('timer'); this.banner = $('banner'); this.pop = $('pop');
    this.popT = 0;
  }
  show(v) { this.el.classList.toggle('hide', !v); }
  setNames(a, b) { this.names[0].textContent = a; this.names[1].textContent = b; }
  update(p, o, time, dt) {
    [p, o].forEach((c, i) => {
      this.hp[i].style.width = c.hp + '%';
      this.hp[i].classList.toggle('low', c.hp < 30);
      if (this.trailV[i] > c.hp) this.trailV[i] = Math.max(c.hp, this.trailV[i] - dt * 35);
      else this.trailV[i] = c.hp;
      this.trail[i].style.width = this.trailV[i] + '%';
      this.pips[i].innerHTML = '<i class="' + (c.wins > 0 ? 'on' : '') + '"></i><i class="' + (c.wins > 1 ? 'on' : '') + '"></i>';
    });
    this.timer.textContent = Math.max(0, Math.ceil(time));
    if (this.popT > 0 && (this.popT -= dt) <= 0) this.pop.classList.remove('show');
  }
  say(text, sub = '', ms = 1400) {
    this.banner.innerHTML = `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`;
    this.banner.classList.remove('show'); void this.banner.offsetWidth; this.banner.classList.add('show');
    clearTimeout(this.bt); if (ms) this.bt = setTimeout(() => this.banner.classList.remove('show'), ms);
  }
  hide() { this.banner.classList.remove('show'); }
  popText(text, cls = '') {
    this.pop.textContent = text; this.pop.className = 'show ' + cls;
    void this.pop.offsetWidth; this.popT = 0.8;
  }
}
