import { UPGRADES, WORLD } from './config.js';
import { upgradeCost } from './shop.js';
import { money, clamp } from './util.js';

const MAP_RANGE = 165; // metres from edge to edge of the minimap window

export class Hud {
  constructor(root) {
    root.innerHTML = `
      <div id="crosshair"><span></span><span></span><span></span><span></span><b></b></div>

      <div id="topleft" class="panel">
        <div class="cash" id="cash">$0</div>
        <div class="sub"><span id="rep">REP 0</span> · <span id="jobs">0 JOBS</span> · <span id="bagged">0 BAGGED</span></div>
      </div>

      <div id="callbox" class="panel hidden">
        <div class="label" id="callstate">DISPATCH</div>
        <div class="addr" id="calladdr"></div>
        <div class="sub" id="callmeta"></div>
      </div>

      <div id="minimapwrap">
        <canvas id="minimap" width="220" height="220"></canvas>
        <div id="mapscale">N</div>
      </div>

      <div id="log"></div>

      <div id="bottom">
        <div class="bar health"><i id="healthfill"></i><em>VITALS</em></div>
        <div class="bar heat"><i id="heatfill"></i><em id="heatlabel">PACK</em></div>
        <div id="trapstate">TRAP · READY</div>
      </div>

      <div id="capture" class="hidden"><div class="capbar"><i id="capfill"></i></div><span>WRANGLING</span></div>

      <div id="prompt" class="hidden"></div>
      <div id="toast" class="hidden"></div>
      <div id="slime"></div>
      <div id="hurt"></div>

      <div id="shop" class="overlay hidden">
        <div class="sheet">
          <h2>FIREHOUSE — EQUIPMENT</h2>
          <p class="lead">Number keys buy. <b>ESC</b> or <b>E</b> to leave.</p>
          <div id="shoplist"></div>
          <div class="foot"><span id="shopcash">$0</span><span>Progress saves automatically.</span></div>
        </div>
      </div>

      <div id="pause" class="overlay hidden">
        <div class="sheet">
          <h2>ECTOCITY</h2>
          <div class="cols">
            <div>
              <h3>On foot</h3>
              <ul>
                <li><b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump</li>
                <li><b>Mouse</b> look · <b>LMB</b> proton stream</li>
                <li><b>RMB</b> wrangle — drag a ghost while streaming</li>
                <li><b>G</b> throw trap · <b>E</b> open trap / interact</li>
                <li><b>F</b> enter the Ecto-1 · <b>T</b> radio dispatch</li>
                <li><b>H</b> recall the trap (stand next to it)</li>
              </ul>
            </div>
            <div>
              <h3>Driving</h3>
              <ul>
                <li><b>W/S</b> throttle & brake · <b>A/D</b> steer</li>
                <li><b>Space</b> handbrake · <b>Q</b> siren</li>
                <li><b>F</b> get out</li>
              </ul>
              <h3>The job</h3>
              <ul>
                <li>Stream a ghost until its bar empties — it turns blue.</li>
                <li>Throw the trap under it, then open it.</li>
                <li>Streaming buildings costs you money.</li>
                <li>Go back to the firehouse to spend it.</li>
              </ul>
            </div>
          </div>
          <p class="lead" id="pausehint">Click to play</p>
        </div>
      </div>

      <div id="dead" class="overlay hidden">
        <div class="sheet">
          <h2 class="bad">SLIMED</h2>
          <p class="lead" id="deadtext"></p>
          <p class="lead">Click to wake up at the firehouse.</p>
        </div>
      </div>
    `;

    const $ = (id) => root.querySelector('#' + id);
    this.el = {
      cash: $('cash'), rep: $('rep'), jobs: $('jobs'), bagged: $('bagged'),
      callbox: $('callbox'), callstate: $('callstate'), calladdr: $('calladdr'),
      callmeta: $('callmeta'), log: $('log'),
      healthfill: $('healthfill'), heatfill: $('heatfill'), heatlabel: $('heatlabel'),
      trapstate: $('trapstate'), capture: $('capture'), capfill: $('capfill'),
      prompt: $('prompt'), toast: $('toast'), slime: $('slime'), hurt: $('hurt'),
      shop: $('shop'), shoplist: $('shoplist'), shopcash: $('shopcash'),
      pause: $('pause'), pausehint: $('pausehint'), dead: $('dead'), deadtext: $('deadtext'),
      crosshair: $('crosshair'),
      minimap: $('minimap'),
    };

    this.ctx = this.el.minimap.getContext('2d');
    this.logLines = [];
    this.toastT = 0;
    this._buildShop();
  }

  _buildShop() {
    const keys = Object.keys(UPGRADES);
    this.shopKeys = keys;
    this.el.shoplist.innerHTML = keys
      .map(
        (k, i) => `
        <div class="row" data-key="${k}">
          <span class="num">${i + 1}</span>
          <span class="name">${UPGRADES[k].name}<em>${UPGRADES[k].blurb}</em></span>
          <span class="lvl" data-lvl></span>
          <span class="cost" data-cost></span>
        </div>`
      )
      .join('');
    this.shopRows = keys.map((k) => this.el.shoplist.querySelector(`[data-key="${k}"]`));
  }

  log(text, kind = 'info') {
    this.logLines.push({ text, kind, t: 0 });
    if (this.logLines.length > 6) this.logLines.shift();
    this.el.log.innerHTML = this.logLines
      .map((l) => `<div class="line ${l.kind}">${l.text}</div>`)
      .join('');
  }

  toast(text, kind = 'good') {
    this.el.toast.className = kind;
    this.el.toast.innerHTML = text;
    this.toastT = 4.2;
  }

  setPrompt(text) {
    if (text) {
      this.el.prompt.innerHTML = text;
      this.el.prompt.classList.remove('hidden');
    } else {
      this.el.prompt.classList.add('hidden');
    }
  }

  showShop(show, state) {
    this.el.shop.classList.toggle('hidden', !show);
    if (show) this.refreshShop(state);
  }

  refreshShop(state) {
    this.el.shopcash.textContent = money(state.cash);
    this.shopKeys.forEach((k, i) => {
      const u = UPGRADES[k];
      const lvl = state.levels[k];
      const row = this.shopRows[i];
      const cost = upgradeCost(k, lvl);
      row.querySelector('[data-lvl]').innerHTML =
        `<span class="pips">${'●'.repeat(lvl)}${'○'.repeat(u.max - lvl)}</span>` +
        `<em>${lvl > 0 ? u.effect(lvl) : 'stock'}</em>`;
      const maxed = lvl >= u.max;
      row.querySelector('[data-cost]').textContent = maxed ? 'MAX' : money(cost);
      row.classList.toggle('maxed', maxed);
      row.classList.toggle('poor', !maxed && state.cash < cost);
    });
  }

  showPause(show, hint) {
    this.el.pause.classList.toggle('hidden', !show);
    if (hint) this.el.pausehint.textContent = hint;
  }

  showDead(show, text) {
    this.el.dead.classList.toggle('hidden', !show);
    if (text) this.el.deadtext.innerHTML = text;
  }

  update(dt, g) {
    const { state, player, pack, trap, dispatch, ghosts } = g;

    this.el.cash.textContent = money(state.cash);
    this.el.rep.textContent = `REP ${state.rep}`;
    this.el.jobs.textContent = `${state.jobsDone} JOBS`;
    this.el.bagged.textContent = `${state.bagged} BAGGED`;

    // Call box.
    if (dispatch.call) {
      this.el.callbox.classList.remove('hidden');
      const enroute = dispatch.state === 'enroute';
      const d = Math.round(
        Math.hypot(player.pos.x - dispatch.call.spot.x, player.pos.z - dispatch.call.spot.z)
      );
      this.el.callstate.textContent = enroute ? 'ACTIVE CALL — EN ROUTE' : 'ON SCENE';
      this.el.calladdr.textContent = dispatch.call.spot.name;
      this.el.callmeta.innerHTML = enroute
        ? `${dispatch.call.headline} · ${d} m · fee ${money(dispatch.call.payout)}`
        : `${ghosts.list.length} left · fee ${money(dispatch.call.payout)} · damage ` +
          `<span class="bad">${money(-dispatch.call.damage)}</span>`;
    } else {
      this.el.callbox.classList.add('hidden');
    }

    // Bars.
    const hp = clamp(player.health / 100, 0, 1);
    this.el.healthfill.style.width = (hp * 100).toFixed(1) + '%';
    this.el.healthfill.style.background =
      hp > 0.5 ? '#4dffb0' : hp > 0.22 ? '#ffd34a' : '#ff4d6a';

    const heat = pack.overheatFrac;
    this.el.heatfill.style.width = (heat * 100).toFixed(1) + '%';
    this.el.heatfill.style.background = pack.venting
      ? '#ff4d6a'
      : heat > 0.75
        ? '#ffa23a'
        : '#7fd4ff';
    this.el.heatlabel.textContent = pack.venting ? 'VENTING' : 'PACK';
    this.el.heatlabel.classList.toggle('warn', pack.venting);

    // Trap.
    let ts = 'TRAP · ON BELT';
    if (trap.state === 'ground') ts = trap.canPickup ? 'TRAP · H TO RECALL' : 'TRAP · DEPLOYED';
    else if (trap.state === 'open') ts = 'TRAP · OPEN';
    else if (trap.state === 'cooldown') ts = 'TRAP · CYCLING';
    this.el.trapstate.textContent = ts;
    this.el.trapstate.className = trap.state === 'open' ? 'live' : '';

    // Capture progress.
    const cap = trap.capturing;
    if (cap) {
      this.el.capture.classList.remove('hidden');
      this.el.capfill.style.width = (clamp(cap.captureProgress, 0, 1) * 100).toFixed(1) + '%';
    } else {
      this.el.capture.classList.add('hidden');
    }

    // Crosshair state: locked onto an entity, weakened, or nothing.
    const tgt = pack.target;
    this.el.crosshair.className = player.inVan
      ? 'hidden'
      : tgt
        ? tgt.weakened ? 'weak' : 'hot'
        : '';

    // Screen effects.
    this.el.slime.style.opacity = (player.slime * 0.55).toFixed(3);
    this.el.hurt.style.opacity = (clamp(1 - player.health / 45, 0, 1) * 0.5).toFixed(3);

    if (this.toastT > 0) {
      this.toastT -= dt;
      this.el.toast.classList.remove('hidden');
      this.el.toast.style.opacity = clamp(this.toastT, 0, 1).toFixed(2);
    } else {
      this.el.toast.classList.add('hidden');
    }

    this._drawMinimap(g);
  }

  _drawMinimap(g) {
    const { player, world, dispatch, ghosts, van, pkeRange } = g;
    const c = this.ctx;
    const S = 220;
    const R = S / 2;
    const scale = R / MAP_RANGE;
    const px = player.pos.x;
    const pz = player.pos.z;

    c.save();
    c.clearRect(0, 0, S, S);
    c.beginPath();
    c.arc(R, R, R - 2, 0, Math.PI * 2);
    c.clip();

    c.fillStyle = '#0d1017';
    c.fillRect(0, 0, S, S);

    // Blocks (everything that isn't a block reads as road).
    const half = WORLD.size / 2;
    c.fillStyle = '#1e232c';
    const i0 = Math.max(0, Math.floor((px - MAP_RANGE + half) / WORLD.cell));
    const i1 = Math.min(WORLD.gridN - 1, Math.ceil((px + MAP_RANGE + half) / WORLD.cell));
    const j0 = Math.max(0, Math.floor((pz - MAP_RANGE + half) / WORLD.cell));
    const j1 = Math.min(WORLD.gridN - 1, Math.ceil((pz + MAP_RANGE + half) / WORLD.cell));
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const x0 = i * WORLD.cell + WORLD.road / 2 - half;
        const z0 = j * WORLD.cell + WORLD.road / 2 - half;
        c.fillRect(
          R + (x0 - px) * scale,
          R + (z0 - pz) * scale,
          WORLD.block * scale,
          WORLD.block * scale
        );
      }
    }

    const toMap = (x, z) => [R + (x - px) * scale, R + (z - pz) * scale];

    // Firehouse.
    const [hx, hz] = toMap(world.hq.x, world.hq.z);
    c.fillStyle = '#ffc65c';
    c.beginPath();
    c.arc(hx, hz, 5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#0d1017';
    c.font = 'bold 7px monospace';
    c.textAlign = 'center';
    c.fillText('H', hx, hz + 2.5);

    // Van.
    if (van) {
      const [vx, vz] = toMap(van.pos.x, van.pos.z);
      c.fillStyle = '#e8eaee';
      c.fillRect(vx - 3, vz - 3, 6, 6);
    }

    // Waypoint.
    if (dispatch.call && dispatch.state === 'enroute') {
      const s = dispatch.call.spot;
      let [wx, wz] = toMap(s.x, s.z);
      const d = Math.hypot(wx - R, wz - R);
      const edge = R - 12;
      if (d > edge) {
        // Clamp to the rim so you always know which way to drive.
        wx = R + ((wx - R) / d) * edge;
        wz = R + ((wz - R) / d) * edge;
      }
      c.fillStyle = '#4dffb0';
      c.beginPath();
      c.moveTo(wx, wz - 7);
      c.lineTo(wx + 6, wz + 5);
      c.lineTo(wx - 6, wz + 5);
      c.closePath();
      c.fill();
    }

    // Ghosts inside P.K.E. range.
    for (const gh of ghosts.list) {
      const d = Math.hypot(gh.pos.x - px, gh.pos.z - pz);
      if (d > pkeRange) continue;
      const [gx, gz] = toMap(gh.pos.x, gh.pos.z);
      c.fillStyle = gh.weakened ? '#9ad8ff' : '#' + gh.cfg.color.toString(16).padStart(6, '0');
      c.beginPath();
      c.arc(gx, gz, 3.4, 0, Math.PI * 2);
      c.fill();
    }

    // Trap.
    if (g.trap.deployed) {
      const [tx, tz] = toMap(g.trap.pos.x, g.trap.pos.z);
      c.strokeStyle = '#fff3c4';
      c.lineWidth = 1.5;
      c.strokeRect(tx - 3, tz - 3, 6, 6);
    }

    // Player arrow.
    c.save();
    c.translate(R, R);
    c.rotate(-player.yaw + Math.PI);
    c.fillStyle = '#7fd4ff';
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(6, 7);
    c.lineTo(0, 4);
    c.lineTo(-6, 7);
    c.closePath();
    c.fill();
    c.restore();

    c.restore();

    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(R, R, R - 2, 0, Math.PI * 2);
    c.stroke();
  }
}
