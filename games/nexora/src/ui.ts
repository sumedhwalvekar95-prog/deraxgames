import { HEROES, HERO_LIST } from './heroes';
import { getFormatLabel, isTeamFormat, type LobbySnapshot } from './multiplayer';
import type { GameMode, GameSettings, HeroId, HudSnapshot, MpCategory, MpFormat, ScreenState } from './types';

export interface UICallbacks {
  onOpenHeroes: () => void;
  onOpenCollection: () => void;
  onOpenMultiplayer: () => void;
  onConfirmHero: () => void;
  onBackFromHeroes: () => void;
  onBackFromModes: () => void;
  onBackFromMultiplayer: () => void;
  onMpSetMode: (category: MpCategory, format: MpFormat) => void;
  onMpSelectTeam: (team: 'blue' | 'red') => void;
  onMpQuickMatch: (callsign: string) => void;
  onMpCreateRoom: (callsign: string) => void;
  onMpJoinRoom: (roomId: string, callsign: string) => void;
  onMpRetry: () => void;
  onMpToggleReady: () => void;
  onMpStartMatch: () => void;
  onMpCallsignChange: (callsign: string) => void;
  onDeployArena: () => void;
  onSelectHero: (hero: HeroId) => void;
  onSelectMode: (mode: GameMode) => void;
  onSettingsChange: (settings: GameSettings) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnMenu: () => void;
  onTogglePause: () => void;
  onToggleMute: () => boolean;
  onToggleInstantCooldowns: () => void;
  onResetTrainingBots: () => void;
  onUiClick: () => void;
}

const PVP_FORMATS: Array<{ id: MpFormat; label: string }> = [
  { id: '1v1', label: '1v1' },
  { id: '2v2', label: '2v2' },
  { id: '3v3', label: '3v3' },
  { id: 'ffa', label: 'FREE FOR ALL' },
];

const COOP_FORMATS: Array<{ id: MpFormat; label: string }> = [
  { id: 'solo', label: 'SOLO' },
  { id: 'coop2', label: '2P CO-OP' },
  { id: 'coop3', label: '3P CO-OP' },
  { id: 'coop4', label: '4P CO-OP' },
];

export class NexoraUI {
  private cb: UICallbacks;
  private screenMenu = document.getElementById('screen-menu')!;
  private screenHeroes = document.getElementById('screen-heroes')!;
  private screenMode = document.getElementById('screen-mode')!;
  private screenMultiplayer = document.getElementById('screen-multiplayer')!;
  private modalSettings = document.getElementById('modal-settings')!;
  private modalPause = document.getElementById('modal-pause')!;
  private modalGameover = document.getElementById('modal-gameover')!;
  private hud = document.getElementById('hud')!;
  private loadingGate = document.getElementById('loading-gate')!;
  private loadingStatus = document.getElementById('loading-status')!;

  private banner = document.getElementById('hud-banner')!;
  private bannerTimer = 0;
  private hudCountdown = document.getElementById('hud-countdown')!;
  private hudObjective = document.getElementById('hud-objective')!;
  private hudBossBar = document.getElementById('hud-boss-bar')!;
  private bossNameEl = document.getElementById('boss-name')!;
  private bossHpTextEl = document.getElementById('boss-hp-text')!;
  private bossHpFillEl = document.getElementById('boss-hp-fill')!;
  private hudReviveBox = document.getElementById('hud-revive-box')!;
  private hudReviveLabel = document.getElementById('hud-revive-label')!;
  private hudReviveFill = document.getElementById('hud-revive-fill')!;
  private hitmarker = document.getElementById('hitmarker')!;
  private hitmarkerTimer = 0;
  private damageVignette = document.getElementById('damage-vignette')!;
  private damageFlash = 0;
  private damageLayer = document.getElementById('damage-layer')!;
  private killfeed = document.getElementById('hud-killfeed')!;
  private trainingBar = document.getElementById('training-bar')!;
  private btnTrainCd = document.getElementById('btn-train-cd')!;
  private btnHudMute = document.getElementById('btn-hud-mute')!;

  // Multiplayer Lobby elements
  private mpStatusPill = document.getElementById('mp-status-pill')!;
  private mpStatusText = document.getElementById('mp-status-text')!;
  private mpNotice = document.getElementById('mp-notice')!;
  private mpNoticeTitle = document.getElementById('mp-notice-title')!;
  private mpNoticeBody = document.getElementById('mp-notice-body')!;
  private btnMpRetry = document.getElementById('btn-mp-retry') as HTMLButtonElement;
  private btnMpCopy = document.getElementById('btn-mp-copy') as HTMLButtonElement;
  private tabMpPvp = document.getElementById('tab-mp-pvp') as HTMLButtonElement;
  private tabMpCoop = document.getElementById('tab-mp-coop') as HTMLButtonElement;
  private mpFormatBar = document.getElementById('mp-format-bar')!;
  private mpTeamRow = document.getElementById('mp-team-row')!;
  private btnTeamBlue = document.getElementById('btn-team-blue') as HTMLButtonElement;
  private btnTeamRed = document.getElementById('btn-team-red') as HTMLButtonElement;
  private inpMpName = document.getElementById('inp-mp-name') as HTMLInputElement;
  private inpMpCode = document.getElementById('inp-mp-code') as HTMLInputElement;
  private btnMpQuick = document.getElementById('btn-mp-quick') as HTMLButtonElement;
  private btnMpCreate = document.getElementById('btn-mp-create') as HTMLButtonElement;
  private btnMpJoin = document.getElementById('btn-mp-join') as HTMLButtonElement;
  private btnMpReady = document.getElementById('btn-mp-ready') as HTMLButtonElement;
  private btnMpStart = document.getElementById('btn-mp-start') as HTMLButtonElement;
  private mpMetaEndpoint = document.getElementById('mp-meta-endpoint')!;
  private mpMetaFormat = document.getElementById('mp-meta-format')!;
  private mpMetaRoom = document.getElementById('mp-meta-room')!;
  private mpMetaStatus = document.getElementById('mp-meta-status')!;
  private mpLobbyTitle = document.getElementById('mp-lobby-title')!;
  private mpPlayerCount = document.getElementById('mp-player-count')!;
  private mpPlayerList = document.getElementById('mp-player-list')!;
  private mpHeroPills = new Map<HeroId, HTMLButtonElement>();
  private lastRoomCode: string | null = null;
  private renderedCategory: MpCategory | null = null;

  private heroCards = new Map<HeroId, HTMLElement>();
  private heroPortraitImgs = new Map<HeroId, HTMLImageElement>();
  private portraitUrls = new Map<HeroId, string>();
  private modeCards: NodeListOf<HTMLElement>;

  constructor(callbacks: UICallbacks) {
    this.cb = callbacks;
    this.modeCards = document.querySelectorAll<HTMLElement>('.mode-card');
    this.buildHeroCards();
    this.buildMpHeroBar();
    this.buildMpFormatBar('pvp', '2v2');
    this.bindEvents();
  }

  private buildMpFormatBar(category: MpCategory, activeFormat: MpFormat): void {
    const list = category === 'coop' ? COOP_FORMATS : PVP_FORMATS;
    if (this.renderedCategory !== category) {
      this.renderedCategory = category;
      this.mpFormatBar.innerHTML = '';
      for (const f of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `mp-format-pill ${category === 'coop' ? 'coop' : ''}`;
        btn.dataset.format = f.id;
        btn.textContent = f.label;
        btn.addEventListener('click', () => {
          this.cb.onUiClick();
          this.cb.onMpSetMode(category, f.id);
        });
        this.mpFormatBar.appendChild(btn);
      }
    }
    this.mpFormatBar.querySelectorAll<HTMLButtonElement>('.mp-format-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.format === activeFormat);
    });
  }

  private buildHeroCards(): void {
    const container = document.getElementById('hero-cards-container')!;
    container.innerHTML = '';

    for (const hero of HERO_LIST) {
      const card = document.createElement('div');
      card.className = 'hero-card';
      card.style.setProperty('--card-accent', hero.accentHex);
      card.dataset.hero = hero.id;
      card.innerHTML = `
        <div class="hero-preview">
          <img alt="${hero.name} preview" />
        </div>
        <div>
          <div class="hero-card-name">${hero.name}</div>
          <div class="hero-card-role">${hero.title}</div>
        </div>
        <div class="hero-stats">
          <div><div class="hero-stat-lbl">HEALTH</div><div class="hero-stat-val">${hero.maxHp} HP</div></div>
          <div><div class="hero-stat-lbl">SPEED</div><div class="hero-stat-val">${hero.moveSpeed.toFixed(1)} m/s</div></div>
          <div style="grid-column:span 2"><div class="hero-stat-lbl">PRIMARY WEAPON</div><div class="hero-stat-val">${hero.primaryWeapon.name}</div></div>
        </div>
        <div class="hero-ability-list">
          <div class="hero-ability-item">
            <div class="hero-ability-icon">${hero.ability1.iconSvg}</div>
            <div class="hero-ability-text">
              <strong>[Q] ${hero.ability1.name}</strong>
              <span>${hero.ability1.description}</span>
            </div>
          </div>
          <div class="hero-ability-item">
            <div class="hero-ability-icon">${hero.ability2.iconSvg}</div>
            <div class="hero-ability-text">
              <strong>[E] ${hero.ability2.name}</strong>
              <span>${hero.ability2.description}</span>
            </div>
          </div>
          <div class="hero-ability-item">
            <div class="hero-ability-icon">${hero.ultimate.iconSvg}</div>
            <div class="hero-ability-text">
              <strong>[F] ULT: ${hero.ultimate.name}</strong>
              <span>${hero.ultimate.description}</span>
            </div>
          </div>
        </div>
      `;
      const img = card.querySelector<HTMLImageElement>('.hero-preview img')!;
      this.heroPortraitImgs.set(hero.id, img);
      card.addEventListener('click', () => {
        this.cb.onUiClick();
        this.cb.onSelectHero(hero.id);
      });
      container.appendChild(card);
      this.heroCards.set(hero.id, card);
    }
  }

  public setHeroPortraits(portraits: Map<HeroId, string>): void {
    this.portraitUrls = portraits;
    portraits.forEach((url, id) => {
      const img = this.heroPortraitImgs.get(id);
      if (img) img.src = url;
    });
  }

  private buildMpHeroBar(): void {
    const bar = document.getElementById('mp-hero-bar');
    if (!bar) return;
    bar.innerHTML = '';
    for (const hero of HERO_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-hero-pill';
      btn.style.setProperty('--pill-accent', hero.accentHex);
      btn.textContent = hero.name;
      btn.addEventListener('click', () => {
        this.cb.onUiClick();
        this.cb.onSelectHero(hero.id);
      });
      bar.appendChild(btn);
      this.mpHeroPills.set(hero.id, btn);
    }
  }

  public setCallsign(name: string): void {
    if (this.inpMpName) {
      this.inpMpName.value = name;
    }
  }

  private getCallsign(): string {
    return this.inpMpName.value.trim() || 'OPERATIVE';
  }

  private bindEvents(): void {
    document.getElementById('btn-play')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onOpenHeroes();
    });
    document.getElementById('btn-multiplayer')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onOpenMultiplayer();
    });
    document.getElementById('btn-collection')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onOpenCollection();
    });
    document.getElementById('btn-mp-back')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onBackFromMultiplayer();
    });
    this.tabMpPvp.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpSetMode('pvp', '2v2');
    });
    this.tabMpCoop.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpSetMode('coop', 'coop4');
    });
    this.btnTeamBlue.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpSelectTeam('blue');
    });
    this.btnTeamRed.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpSelectTeam('red');
    });
    this.btnMpQuick.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpQuickMatch(this.getCallsign());
    });
    this.btnMpCreate.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpCreateRoom(this.getCallsign());
    });
    this.btnMpJoin.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpJoinRoom(this.inpMpCode.value.trim(), this.getCallsign());
    });
    this.btnMpRetry.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpRetry();
    });
    this.inpMpCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.cb.onUiClick();
        this.cb.onMpJoinRoom(this.inpMpCode.value.trim(), this.getCallsign());
      }
    });
    this.inpMpName.addEventListener('change', () => {
      this.cb.onMpCallsignChange(this.getCallsign());
    });
    this.btnMpReady.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpToggleReady();
    });
    this.btnMpStart.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onMpStartMatch();
    });
    this.btnMpCopy.addEventListener('click', () => {
      this.cb.onUiClick();
      if (this.lastRoomCode && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(this.lastRoomCode).then(() => {
          this.btnMpCopy.textContent = 'CODE COPIED!';
          window.setTimeout(() => {
            this.btnMpCopy.textContent = 'INVITE / COPY CODE';
          }, 1500);
        });
      }
    });
    document.getElementById('btn-heroes-back')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onBackFromHeroes();
    });
    document.getElementById('btn-heroes-confirm')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onConfirmHero();
    });
    document.getElementById('btn-mode-back')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onBackFromModes();
    });
    document.getElementById('btn-mode-deploy')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onDeployArena();
    });
    document.getElementById('btn-settings')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.modalSettings.classList.remove('hidden');
    });
    document.getElementById('btn-pause-settings')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.modalSettings.classList.remove('hidden');
    });
    document.getElementById('btn-settings-close')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.modalSettings.classList.add('hidden');
    });

    this.modeCards.forEach((card) => {
      card.addEventListener('click', () => {
        this.cb.onUiClick();
        const mode = card.dataset.mode as GameMode;
        this.cb.onSelectMode(mode);
      });
      card.addEventListener('dblclick', () => {
        this.cb.onUiClick();
        const mode = card.dataset.mode as GameMode;
        this.cb.onSelectMode(mode);
        this.cb.onDeployArena();
      });
    });

    document.getElementById('btn-hud-pause')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onTogglePause();
    });
    this.btnHudMute.addEventListener('click', () => {
      const muted = this.cb.onToggleMute();
      this.btnHudMute.textContent = muted ? 'AUDIO: OFF' : 'AUDIO: ON';
    });
    document.getElementById('btn-pause-resume')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onResume();
    });
    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onRestart();
    });
    document.getElementById('btn-pause-menu')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onReturnMenu();
    });
    document.getElementById('btn-over-retry')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onRestart();
    });
    document.getElementById('btn-over-heroes')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onOpenHeroes();
    });
    document.getElementById('btn-over-menu')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onReturnMenu();
    });
    this.btnTrainCd.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onToggleInstantCooldowns();
    });
    document.getElementById('btn-train-reset')!.addEventListener('click', () => {
      this.cb.onUiClick();
      this.cb.onResetTrainingBots();
    });

    // Settings inputs
    const inpSens = document.getElementById('inp-sens') as HTMLInputElement;
    const inpBgm = document.getElementById('inp-bgm') as HTMLInputElement;
    const inpSfx = document.getElementById('inp-sfx') as HTMLInputElement;
    const inpInv = document.getElementById('inp-invert-y') as HTMLInputElement;

    const emitSettings = () => {
      const s: GameSettings = {
        sensitivity: parseFloat(inpSens.value),
        bgmVolume: parseFloat(inpBgm.value),
        sfxVolume: parseFloat(inpSfx.value),
        invertY: inpInv.checked,
      };
      document.getElementById('val-sens')!.textContent = s.sensitivity.toFixed(1);
      document.getElementById('val-bgm')!.textContent = `${Math.round(s.bgmVolume * 100)}%`;
      document.getElementById('val-sfx')!.textContent = `${Math.round(s.sfxVolume * 100)}%`;
      this.cb.onSettingsChange(s);
    };

    inpSens.addEventListener('input', emitSettings);
    inpBgm.addEventListener('input', emitSettings);
    inpSfx.addEventListener('input', emitSettings);
    inpInv.addEventListener('change', emitSettings);
  }

  public setLoadingStatus(text: string): void {
    this.loadingStatus.textContent = text;
  }

  public setReady(): void {
    this.loadingGate.setAttribute('data-gate', 'ready');
    this.loadingGate.classList.add('hidden');
  }

  public syncSettings(s: GameSettings): void {
    (document.getElementById('inp-sens') as HTMLInputElement).value = String(s.sensitivity);
    (document.getElementById('inp-bgm') as HTMLInputElement).value = String(s.bgmVolume);
    (document.getElementById('inp-sfx') as HTMLInputElement).value = String(s.sfxVolume);
    (document.getElementById('inp-invert-y') as HTMLInputElement).checked = s.invertY;
    document.getElementById('val-sens')!.textContent = s.sensitivity.toFixed(1);
    document.getElementById('val-bgm')!.textContent = `${Math.round(s.bgmVolume * 100)}%`;
    document.getElementById('val-sfx')!.textContent = `${Math.round(s.sfxVolume * 100)}%`;
  }

  public syncMenuRecords(bestScore: number, bestWave: number): void {
    document.getElementById('menu-best-score')!.textContent = String(bestScore);
    document.getElementById('menu-best-wave')!.textContent = `Survival Best: Wave ${bestWave}`;
  }

  public syncSelection(heroId: HeroId, mode: GameMode): void {
    const hero = HEROES[heroId];
    document.documentElement.style.setProperty('--hero-accent', hero.accentHex);

    const footerName = document.getElementById('heroes-selected-name');
    if (footerName) footerName.textContent = `${hero.name} (${hero.title})`;

    const modeHeroName = document.getElementById('mode-hero-name');
    if (modeHeroName) modeHeroName.textContent = hero.name;
    const modeHeroRole = document.getElementById('mode-hero-role');
    if (modeHeroRole) modeHeroRole.textContent = `${hero.title} — ${hero.primaryWeapon.name}`;
    const modeHeroThumb = document.getElementById('mode-hero-thumb') as HTMLImageElement | null;
    const pUrl = this.portraitUrls.get(heroId);
    if (modeHeroThumb && pUrl) modeHeroThumb.src = pUrl;

    document.getElementById('hud-hero-name')!.textContent = hero.name;
    document.getElementById('ab-name-1')!.textContent = hero.ability1.shortName;
    document.getElementById('ab-name-2')!.textContent = hero.ability2.shortName;
    document.getElementById('ab-name-ult')!.textContent = hero.ultimate.shortName;
    document.getElementById('ab-icon-1')!.innerHTML = hero.ability1.iconSvg;
    document.getElementById('ab-icon-2')!.innerHTML = hero.ability2.iconSvg;
    document.getElementById('ab-icon-ult')!.innerHTML = hero.ultimate.iconSvg;

    this.heroCards.forEach((card, id) => {
      card.classList.toggle('selected', id === heroId);
    });
    this.mpHeroPills.forEach((pill, id) => {
      pill.classList.toggle('active', id === heroId);
    });
    this.modeCards.forEach((card) => {
      card.classList.toggle('active', card.dataset.mode === mode);
    });
  }

  public updateMultiplayerLobby(snap: LobbySnapshot): void {
    this.lastRoomCode = snap.roomId;
    const isConnecting = snap.status === 'connecting';
    const isReconnecting = snap.status === 'reconnecting';
    const isBusy = isConnecting || isReconnecting;
    const inRoom = Boolean(snap.roomId) && (snap.status === 'connected' || snap.status === 'in_match');
    const teamMode = isTeamFormat(snap.format);
    const isSoloCoop = snap.category === 'coop' && snap.format === 'solo';

    // Category tabs & format bar
    this.tabMpPvp.classList.toggle('active', snap.category === 'pvp');
    this.tabMpCoop.classList.toggle('active', snap.category === 'coop');
    this.buildMpFormatBar(snap.category, snap.format);

    // Team selector (1v1, 2v2, 3v3)
    this.mpTeamRow.classList.toggle('hidden', !teamMode);
    this.btnTeamBlue.classList.toggle('active', snap.localTeam === 'blue');
    this.btnTeamRed.classList.toggle('active', snap.localTeam === 'red');

    // Quick match label adapts for Solo Co-op vs Online Matchmaking
    this.btnMpQuick.textContent = isSoloCoop ? 'LAUNCH SOLO CO-OP' : 'QUICK MATCH';
    this.mpLobbyTitle.textContent = snap.category === 'coop' ? 'CO-OP SQUAD LOBBY' : 'PVP MATCH LOBBY';

    // Status pill
    this.mpStatusPill.classList.remove('connecting', 'connected', 'error');
    if (isReconnecting) {
      this.mpStatusPill.classList.add('connecting');
      this.mpStatusText.textContent = `RECONNECTING (${snap.reconnectAttempt}/${snap.reconnectMaxAttempts})...`;
    } else if (isConnecting) {
      this.mpStatusPill.classList.add('connecting');
      this.mpStatusText.textContent = 'CONNECTING TO COLYSEUS...';
    } else if (inRoom) {
      this.mpStatusPill.classList.add('connected');
      this.mpStatusText.textContent = `CONNECTED • ROOM ${snap.roomId}`;
    } else if (snap.status === 'error') {
      this.mpStatusPill.classList.add('error');
      this.mpStatusText.textContent = 'CONNECTION ERROR';
    } else {
      this.mpStatusText.textContent = 'COLYSEUS READY';
    }

    // Notice banner + Retry / Invite actions
    this.mpNotice.classList.remove('error', 'connected');
    this.btnMpRetry.classList.toggle('hidden', !snap.canRetry);
    if (isReconnecting) {
      this.mpNotice.classList.add('error');
      this.mpNoticeTitle.textContent = `RECONNECTING TO ROOM (${snap.reconnectAttempt}/${snap.reconnectMaxAttempts})...`;
      this.mpNoticeBody.textContent =
        snap.errorMessage || 'Connection interrupted. Attempting to rejoin your Colyseus session...';
      this.btnMpCopy.classList.add('hidden');
    } else if (snap.status === 'error' && snap.errorMessage) {
      this.mpNotice.classList.add('error');
      this.mpNoticeTitle.textContent = 'CONNECTION FAILED';
      this.mpNoticeBody.textContent = snap.errorMessage;
      this.btnMpCopy.classList.add('hidden');
    } else if (inRoom && snap.roomId) {
      this.mpNotice.classList.add('connected');
      this.mpNoticeTitle.textContent = snap.isHost
        ? `${snap.isPrivate ? 'PRIVATE ' : ''}ROOM ACTIVE — YOU ARE THE HOST`
        : 'CONNECTED TO MULTIPLAYER ROOM';
      this.mpNoticeBody.innerHTML = `Share Room Code <code>${snap.roomId}</code> to invite friends on <code>${snap.endpoint}</code>. Toggle <b>READY</b> and have the host click <b>START MATCH</b>.`;
      this.btnMpCopy.classList.remove('hidden');
    } else if (isConnecting) {
      this.mpNoticeTitle.textContent = 'CONNECTING TO COLYSEUS SERVER...';
      this.mpNoticeBody.innerHTML = `Joining <code>my_room</code> (${getFormatLabel(snap.format)}) on <code>${snap.endpoint}</code>...`;
      this.btnMpCopy.classList.add('hidden');
    } else {
      this.mpNoticeTitle.textContent =
        snap.category === 'coop' ? 'CO-OP WAVE ASSAULT READY' : 'PVP ARENA MATCHMAKING READY';
      this.mpNoticeBody.innerHTML =
        snap.category === 'coop'
          ? `Team up against escalating AI waves &amp; Boss battles with teammate revives on <code>${snap.endpoint}</code> (<code>my_room</code>).`
          : `Endpoint: <code>${snap.endpoint}</code> (<code>my_room</code>) &mdash; Select <b>1v1 / 2v2 / 3v3 / FFA</b>, pick your team &amp; hero, and click <b>QUICK MATCH</b> or <b>CREATE PRIVATE ROOM</b>.`;
      this.btnMpCopy.classList.add('hidden');
    }

    // Matchmaking buttons
    this.btnMpQuick.disabled = isBusy;
    this.btnMpQuick.classList.toggle('btn-disabled', isBusy);
    this.btnMpCreate.disabled = isBusy || isSoloCoop;
    this.btnMpCreate.classList.toggle('btn-disabled', isBusy || isSoloCoop);
    this.btnMpJoin.disabled = isBusy;
    this.btnMpJoin.classList.toggle('btn-disabled', isBusy);
    this.inpMpCode.disabled = isBusy;

    // Metadata
    this.mpMetaEndpoint.textContent = snap.endpoint.replace(/^https?:\/\//, '');
    this.mpMetaFormat.textContent = `${snap.category.toUpperCase()} • ${getFormatLabel(snap.format)}`;
    this.mpMetaRoom.textContent = snap.roomId || 'Not in a room';
    this.mpMetaStatus.classList.remove('online', 'offline');
    if (inRoom) {
      this.mpMetaStatus.textContent = `Connected (${snap.roomName || 'my_room'})`;
      this.mpMetaStatus.classList.add('online');
    } else if (isReconnecting) {
      this.mpMetaStatus.textContent = `Reconnecting (${snap.reconnectAttempt}/${snap.reconnectMaxAttempts})...`;
      this.mpMetaStatus.classList.add('offline');
    } else if (isConnecting) {
      this.mpMetaStatus.textContent = 'Connecting...';
      this.mpMetaStatus.classList.add('offline');
    } else if (snap.status === 'error') {
      this.mpMetaStatus.textContent = 'Disconnected / Error';
      this.mpMetaStatus.classList.add('offline');
    } else {
      this.mpMetaStatus.textContent = 'Ready to connect';
      this.mpMetaStatus.classList.add('online');
    }

    // Player List
    const maxSlots = Math.max(1, snap.maxClients || 4);
    this.mpPlayerCount.textContent = `${snap.players.length} / ${maxSlots} CONNECTED`;
    this.mpPlayerList.innerHTML = '';

    for (let i = 0; i < maxSlots; i++) {
      const p = snap.players[i];
      const row = document.createElement('div');
      if (p) {
        const heroCfg = HEROES[p.hero] || HEROES.volt;
        row.className = 'mp-slot occupied';
        row.style.setProperty('--slot-accent', heroCfg.accentHex);

        const left = document.createElement('div');
        left.className = 'mp-slot-left';

        const nameEl = document.createElement('span');
        nameEl.className = 'mp-slot-name';
        nameEl.textContent = p.name;
        left.appendChild(nameEl);

        if (p.sessionId === snap.sessionId) {
          const youBadge = document.createElement('span');
          youBadge.className = 'mp-badge you';
          youBadge.textContent = 'YOU';
          left.appendChild(youBadge);
        }
        if (p.isHost) {
          const hostBadge = document.createElement('span');
          hostBadge.className = 'mp-badge host';
          hostBadge.textContent = 'HOST';
          left.appendChild(hostBadge);
        }
        if (teamMode && (p.team === 'blue' || p.team === 'red')) {
          const teamBadge = document.createElement('span');
          teamBadge.className = `mp-badge team-${p.team}`;
          teamBadge.textContent = p.team.toUpperCase();
          left.appendChild(teamBadge);
        } else if (snap.category === 'coop') {
          const allyBadge = document.createElement('span');
          allyBadge.className = 'mp-badge team-coop';
          allyBadge.textContent = 'SQUAD';
          left.appendChild(allyBadge);
        }
        const heroBadge = document.createElement('span');
        heroBadge.className = 'mp-badge hero';
        heroBadge.textContent = heroCfg.name;
        left.appendChild(heroBadge);

        const stateEl = document.createElement('span');
        stateEl.className = `mp-slot-state ${p.ready ? 'ready' : 'waiting'}`;
        stateEl.textContent = p.ready ? 'READY' : 'NOT READY';

        row.appendChild(left);
        row.appendChild(stateEl);
      } else {
        row.className = 'mp-slot';
        const nameEl = document.createElement('span');
        nameEl.className = 'mp-slot-name';
        nameEl.textContent = i === 0 && !inRoom ? 'SLOT 1 — ROOM HOST' : `SLOT ${i + 1}`;
        const stateEl = document.createElement('span');
        stateEl.className = 'mp-slot-state';
        stateEl.textContent = inRoom ? 'WAITING FOR PLAYER' : i === 0 ? 'JOIN OR CREATE A ROOM' : 'EMPTY SLOT';
        row.appendChild(nameEl);
        row.appendChild(stateEl);
      }
      this.mpPlayerList.appendChild(row);
    }

    // READY & START MATCH buttons
    this.btnMpReady.disabled = !inRoom;
    this.btnMpReady.classList.toggle('btn-disabled', !inRoom);
    this.btnMpReady.classList.toggle('btn-ready-active', inRoom && snap.localReady);
    this.btnMpReady.textContent = snap.localReady ? 'READY ✓' : 'READY';

    const canStart = inRoom && snap.isHost && snap.status !== 'in_match';
    this.btnMpStart.disabled = !canStart;
    this.btnMpStart.classList.toggle('btn-disabled', !canStart);
    this.btnMpStart.classList.toggle('btn-primary', canStart);
    this.btnMpStart.textContent = snap.isHost ? 'START MATCH' : 'WAITING FOR HOST';
  }

  public setScreen(screen: ScreenState): void {
    this.screenMenu.classList.toggle('hidden', screen !== 'title');
    this.screenHeroes.classList.toggle('hidden', screen !== 'heroes' && screen !== 'collection');
    this.screenMode.classList.toggle('hidden', screen !== 'mode');
    this.screenMultiplayer.classList.toggle('hidden', screen !== 'multiplayer');
    this.hud.classList.toggle('hidden', screen !== 'playing' && screen !== 'paused');
    this.modalPause.classList.toggle('hidden', screen !== 'paused');
    this.modalGameover.classList.toggle('hidden', screen !== 'gameover');

    if (screen === 'collection') {
      const titleEl = document.getElementById('heroes-screen-title');
      if (titleEl) titleEl.textContent = 'CHARACTER COLLECTION';
      const confirmBtn = document.getElementById('btn-heroes-confirm');
      if (confirmBtn) confirmBtn.textContent = 'PLAY AS HERO';
    } else if (screen === 'heroes') {
      const titleEl = document.getElementById('heroes-screen-title');
      if (titleEl) titleEl.textContent = 'SELECT HERO';
      const confirmBtn = document.getElementById('btn-heroes-confirm');
      if (confirmBtn) confirmBtn.textContent = 'CONFIRM HERO';
    }

    if (screen !== 'paused' && screen !== 'title') {
      this.modalSettings.classList.add('hidden');
    }
  }

  public showResult(
    victory: boolean,
    kills: number,
    deaths: number,
    score: number,
    subtitle = '',
    isMultiplayer = false
  ): void {
    const titleEl = document.getElementById('result-title')!;
    titleEl.textContent = victory ? 'VICTORY' : 'DEFEAT';
    titleEl.style.color = victory ? '#34d399' : '#f87171';
    const subEl = document.getElementById('result-sub')!;
    subEl.textContent = subtitle;
    document.getElementById('res-kills')!.textContent = String(kills);
    document.getElementById('res-deaths')!.textContent = String(deaths);
    document.getElementById('res-score')!.textContent = String(score);
    const retryBtn = document.getElementById('btn-over-retry')!;
    retryBtn.textContent = isMultiplayer ? 'RETURN TO LOBBY NOW' : 'PLAY AGAIN';
    const autoEl = document.getElementById('result-auto-return')!;
    autoEl.classList.toggle('hidden', !isMultiplayer);
  }

  public updateAutoReturnCountdown(secondsRemaining: number | null): void {
    const autoEl = document.getElementById('result-auto-return')!;
    if (secondsRemaining === null || secondsRemaining <= 0) {
      autoEl.classList.add('hidden');
      return;
    }
    autoEl.classList.remove('hidden');
    autoEl.textContent = `Returning to Multiplayer Lobby in ${Math.ceil(secondsRemaining)}s...`;
  }

  public showBanner(text: string, duration = 2.4): void {
    this.banner.textContent = text;
    this.banner.classList.add('visible');
    this.bannerTimer = duration;
  }

  public flashHitmarker(crit = false): void {
    this.hitmarker.classList.add('active');
    this.hitmarker.classList.toggle('crit', crit);
    this.hitmarkerTimer = 0.13;
  }

  public flashDamage(): void {
    this.damageFlash = 1.0;
    this.damageVignette.style.boxShadow = 'inset 0 0 110px rgba(239, 68, 68, 0.72)';
  }

  public addKillFeed(text: string): void {
    const el = document.createElement('div');
    el.className = 'kill-entry';
    el.textContent = text;
    this.killfeed.prepend(el);
    while (this.killfeed.children.length > 4) {
      this.killfeed.lastElementChild?.remove();
    }
    setTimeout(() => el.remove(), 4500);
  }

  public spawnDamageNumber(screenX: number, screenY: number, amount: number, kind: 'normal' | 'crit' | 'heal' = 'normal'): void {
    const el = document.createElement('div');
    el.className = `dmg-num ${kind !== 'normal' ? kind : ''}`;
    el.textContent = kind === 'heal' ? `+${Math.round(amount)}` : `${Math.round(amount)}`;
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    this.damageLayer.appendChild(el);

    let t = 0;
    const step = () => {
      t += 0.016;
      el.style.top = `${screenY - t * 48}px`;
      el.style.opacity = String(Math.max(0, 1 - t / 0.65));
      if (t < 0.65) requestAnimationFrame(step);
      else el.remove();
    };
    requestAnimationFrame(step);
  }

  public updateHud(snap: HudSnapshot, dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.banner.classList.remove('visible');
    }
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.hitmarker.classList.remove('active');
    }
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 3.5);
      this.damageVignette.style.boxShadow = `inset 0 0 110px rgba(239, 68, 68, ${(this.damageFlash * 0.65).toFixed(2)})`;
    }

    // Match start countdown overlay
    if (snap.countdown && snap.countdown > 0) {
      this.hudCountdown.classList.remove('hidden');
      this.hudCountdown.textContent = snap.countdown > 0.5 ? String(Math.ceil(snap.countdown)) : 'FIGHT!';
    } else {
      this.hudCountdown.classList.add('hidden');
    }

    // Objective strip
    if (snap.objectiveText) {
      this.hudObjective.classList.remove('hidden');
      this.hudObjective.textContent = snap.objectiveText;
    } else {
      this.hudObjective.classList.add('hidden');
    }

    // Boss health bar
    if (snap.bossName && snap.bossMaxHp && snap.bossMaxHp > 0 && (snap.bossHp ?? 0) > 0) {
      this.hudBossBar.classList.remove('hidden');
      this.bossNameEl.textContent = `BOSS: ${snap.bossName}`;
      this.bossHpTextEl.textContent = `${Math.ceil(snap.bossHp ?? 0)} / ${snap.bossMaxHp}`;
      const bpct = Math.max(0, Math.min(100, ((snap.bossHp ?? 0) / snap.bossMaxHp) * 100));
      this.bossHpFillEl.style.width = `${bpct}%`;
    } else {
      this.hudBossBar.classList.add('hidden');
    }

    // Downed / Revive prompt
    if (snap.downed) {
      this.hudReviveBox.classList.remove('hidden');
      this.hudReviveBox.classList.add('downed');
      this.hudReviveLabel.textContent = `DOWNED — BLEEDOUT ${Math.ceil(snap.bleedoutTimer ?? 0)}s (AWAITING REVIVE)`;
      const pct = Math.max(0, Math.min(100, ((snap.bleedoutTimer ?? 0) / 20) * 100));
      this.hudReviveFill.style.width = `${pct}%`;
    } else if (snap.revivePrompt) {
      this.hudReviveBox.classList.remove('hidden', 'downed');
      this.hudReviveLabel.textContent = snap.revivePrompt;
      this.hudReviveFill.style.width = `${Math.round((snap.reviveProgress ?? 0) * 100)}%`;
    } else {
      this.hudReviveBox.classList.add('hidden');
    }

    // Vitals
    document.getElementById('hud-hp-text')!.textContent = `${Math.ceil(snap.hp)} / ${snap.maxHp}`;
    const hpPct = Math.max(0, Math.min(100, (snap.hp / snap.maxHp) * 100));
    const hpBar = document.getElementById('hud-hp-bar')!;
    hpBar.style.width = `${hpPct}%`;
    hpBar.style.background =
      hpPct > 45 ? 'linear-gradient(90deg, #10b981, #34d399)' : hpPct > 22 ? '#f59e0b' : '#ef4444';

    const shPct = snap.maxShield > 0 ? Math.max(0, Math.min(100, (snap.shield / snap.maxShield) * 100)) : 0;
    document.getElementById('hud-shield-bar')!.style.width = `${shPct}%`;

    const chips = document.getElementById('hud-status-chips')!;
    chips.innerHTML = snap.statuses.map((s) => `<span class="status-chip">${s}</span>`).join('');

    // Weapon
    document.getElementById('hud-weapon-name')!.textContent = snap.reloading ? 'RELOADING...' : snap.weaponName;
    const ammoCur = document.getElementById('hud-ammo-cur')!;
    ammoCur.textContent = snap.reloading ? '--' : String(snap.ammo);
    ammoCur.classList.toggle('low', !snap.reloading && snap.ammo <= Math.ceil(snap.magSize * 0.25));
    document.getElementById('hud-ammo-max')!.textContent = `/ ${snap.magSize}`;
    document.getElementById('w-slot-1')!.classList.toggle('active', snap.weaponSlot === 1);
    document.getElementById('w-slot-2')!.classList.toggle('active', snap.weaponSlot === 2);

    // Abilities
    this.updateAbilitySlot('1', snap.ab1Cd, snap.ab1Max);
    this.updateAbilitySlot('2', snap.ab2Cd, snap.ab2Max);

    const ultSlot = document.getElementById('ab-slot-ult')!;
    const ultReady = snap.ultCharge >= 100;
    ultSlot.classList.toggle('ready', ultReady);
    document.getElementById('ab-fill-ult')!.style.height = `${Math.min(100, snap.ultCharge)}%`;
    document.getElementById('ab-cd-ult')!.textContent = ultReady ? 'READY' : `${Math.floor(snap.ultCharge)}%`;

    // Scoreboard
    const modeLbl = document.getElementById('hud-mode-lbl')!;
    const modeVal = document.getElementById('hud-mode-val')!;
    const subLbl = document.getElementById('hud-sub-lbl')!;
    const subVal = document.getElementById('hud-sub-val')!;
    const scoreLbl = document.getElementById('hud-score-lbl')!;
    const scoreVal = document.getElementById('hud-score-val')!;

    this.trainingBar.classList.toggle('hidden', snap.mode !== 'training' || Boolean(snap.isMultiplayer) || Boolean(snap.isCoop));
    this.btnTrainCd.textContent = `INSTANT COOLDOWNS: ${snap.instantCooldowns ? 'ON' : 'OFF'}`;

    if (snap.isCoop) {
      modeLbl.textContent = `CO-OP WAVE`;
      modeVal.textContent = String(snap.wave);
      subLbl.textContent = 'HOSTILES';
      subVal.textContent = String(snap.enemiesRemaining);
      scoreLbl.textContent = 'TEAM SCORE';
      scoreVal.textContent = String(snap.teamScore ?? snap.score);
    } else if (snap.isMultiplayer) {
      const teamMode = snap.mpFormat && isTeamFormat(snap.mpFormat);
      modeLbl.textContent = teamMode ? 'BLUE vs RED' : 'PVP KILLS';
      modeVal.textContent = teamMode
        ? `${snap.blueScore ?? 0} — ${snap.redScore ?? 0}`
        : `${snap.kills} / ${snap.targetKills}`;
      subLbl.textContent = 'TIME';
      const m = Math.floor(snap.timeRemaining / 60);
      const sec = Math.floor(snap.timeRemaining % 60);
      subVal.textContent = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      scoreLbl.textContent = 'SCORE';
      scoreVal.textContent = String(snap.score);
    } else if (snap.mode === 'deathmatch') {
      modeLbl.textContent = 'KILLS';
      modeVal.textContent = `${snap.kills} / ${snap.targetKills}`;
      subLbl.textContent = 'TIME';
      const m = Math.floor(snap.timeRemaining / 60);
      const sec = Math.floor(snap.timeRemaining % 60);
      subVal.textContent = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      scoreLbl.textContent = 'SCORE';
      scoreVal.textContent = String(snap.score);
    } else if (snap.mode === 'survival') {
      modeLbl.textContent = 'WAVE';
      modeVal.textContent = String(snap.wave);
      subLbl.textContent = 'HOSTILES';
      subVal.textContent = String(snap.enemiesRemaining);
      scoreLbl.textContent = 'SCORE';
      scoreVal.textContent = String(snap.score);
    } else {
      modeLbl.textContent = 'TRAINING';
      modeVal.textContent = `${snap.kills} KILLS`;
      subLbl.textContent = 'BOTS';
      subVal.textContent = String(snap.enemiesRemaining);
      scoreLbl.textContent = 'SCORE';
      scoreVal.textContent = String(snap.score);
    }
  }

  private updateAbilitySlot(idx: '1' | '2', cd: number, max: number): void {
    const slot = document.getElementById(`ab-slot-${idx}`)!;
    const fill = document.getElementById(`ab-fill-${idx}`)!;
    const cdEl = document.getElementById(`ab-cd-${idx}`)!;
    const ready = cd <= 0.05;
    slot.classList.toggle('ready', ready);
    const pct = max > 0 ? Math.max(0, Math.min(100, (1 - cd / max) * 100)) : 100;
    fill.style.height = `${pct}%`;
    cdEl.textContent = ready ? 'READY' : `${cd.toFixed(1)}s`;
  }
}
