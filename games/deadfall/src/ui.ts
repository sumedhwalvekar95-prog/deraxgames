import type { GameMode, GameSettings, LandmarkZone, PickupItem, RecordsData, SaveData, WeaponSpec } from './types';
import type { ZombieEntity } from './zombies';
import type { ConnectionStatus, MatchOverPayload, RoomStatePayload, SquadMemberState } from './net';
import type { MinimapPeer } from './remotePlayers';
import { loadSavedServerUrl, loadSavedUsername } from './net';

export interface UIHandlers {
  onStartGame: (mode: GameMode) => void;
  onContinueGame: () => void;
  onResume: () => void;
  onPause: () => void;
  onRestart: () => void;
  onReturnMenu: () => void;
  onSettingsChanged: (settings: GameSettings) => void;
  onUiClick: () => void;
  onMpCreateRoom: (serverUrl: string, username: string, mode: GameMode) => void;
  onMpJoinRoom: (serverUrl: string, code: string, username: string) => void;
  onMpToggleReady: () => void;
  onMpStartMatch: () => void;
  onMpLeaveRoom: () => void;
  onMpCloseLobby: () => void;
  onMpReturnLobby: () => void;
}

export class GameUI {
  private loadingGate = document.getElementById('loading-gate')!;
  private loadBarFill = document.getElementById('load-bar-fill')!;
  private loadStatus = document.getElementById('load-status')!;

  private mainMenu = document.getElementById('main-menu')!;
  private hud = document.getElementById('hud')!;
  private crosshair = document.getElementById('crosshair')!;
  private hitmarker = document.getElementById('hitmarker')!;
  private sniperScope = document.getElementById('sniper-scope')!;
  private damageVignette = document.getElementById('damage-vignette')!;
  private killfeed = document.getElementById('killfeed')!;

  private modalModes = document.getElementById('modal-modes')!;
  private modalMultiplayer = document.getElementById('modal-multiplayer')!;
  private modalMpResults = document.getElementById('modal-mp-results')!;
  private modalSettings = document.getElementById('modal-settings')!;
  private modalPause = document.getElementById('modal-pause')!;
  private modalGameover = document.getElementById('modal-gameover')!;
  private modalExit = document.getElementById('modal-exit')!;

  // Multiplayer Co-Op HUD & Results elements
  private mpTeamPanel = document.getElementById('mp-team-panel')!;
  private mpTeamList = document.getElementById('mp-team-list')!;
  private mpReviveBox = document.getElementById('mp-revive-box')!;
  private mpReviveLabel = document.getElementById('mp-revive-label')!;
  private mpReviveFill = document.getElementById('mp-revive-fill')!;

  // Multiplayer Lobby elements
  private mpStatusPill = document.getElementById('mp-status-pill')!;
  private mpStatusText = document.getElementById('mp-status-text')!;
  private mpSetupView = document.getElementById('mp-setup-view')!;
  private mpRoomView = document.getElementById('mp-room-view')!;
  private mpServerUrl = document.getElementById('mp-server-url') as HTMLInputElement;
  private mpUsername = document.getElementById('mp-username') as HTMLInputElement;
  private mpModeSelect = document.getElementById('mp-mode-select') as HTMLSelectElement;
  private mpRoomCodeInput = document.getElementById('mp-room-code-input') as HTMLInputElement;
  private mpRoomCodeDisplay = document.getElementById('mp-room-code-display')!;
  private mpRoomMeta = document.getElementById('mp-room-meta')!;
  private mpRoster = document.getElementById('mp-roster')!;
  private btnMpCopy = document.getElementById('btn-mp-copy') as HTMLButtonElement;
  private btnMpReady = document.getElementById('btn-mp-ready') as HTMLButtonElement;
  private btnMpStart = document.getElementById('btn-mp-start') as HTMLButtonElement;
  private mpNotice = document.getElementById('mp-notice')!;

  private btnContinue = document.getElementById('btn-continue') as HTMLButtonElement;
  private continueTag = document.getElementById('continue-tag')!;
  private menuModeBadge = document.getElementById('menu-mode-badge')!;
  private recScore = document.getElementById('rec-score')!;
  private recWave = document.getElementById('rec-wave')!;

  private hudHp = document.getElementById('hud-hp')!;
  private hpFill = document.getElementById('hp-fill')!;
  private staminaFill = document.getElementById('stamina-fill')!;
  private hudStance = document.getElementById('hud-stance')!;
  private hudGrenades = document.getElementById('hud-grenades')!;
  private hudKills = document.getElementById('hud-kills')!;
  private hudWave = document.getElementById('hud-wave')!;
  private hudHostiles = document.getElementById('hud-hostiles')!;
  private hudScore = document.getElementById('hud-score')!;
  private hudEnv = document.getElementById('hud-env')!;
  private objKicker = document.getElementById('obj-kicker')!;
  private objText = document.getElementById('obj-text')!;
  private bossBarWrap = document.getElementById('boss-bar-wrap')!;
  private bossHpFill = document.getElementById('boss-hp-fill')!;
  private bossHpPct = document.getElementById('boss-hp-pct')!;
  private promptBanner = document.getElementById('prompt-banner')!;

  private hudWeaponName = document.getElementById('hud-weapon-name')!;
  private hudReloadState = document.getElementById('hud-reload-state')!;
  private ammoMag = document.getElementById('ammo-mag')!;
  private ammoRes = document.getElementById('ammo-res')!;
  private weaponSlots = Array.from(document.querySelectorAll<HTMLElement>('.w-slot'));

  private minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private minimapCtx = this.minimapCanvas.getContext('2d')!;

  private setSens = document.getElementById('set-sens') as HTMLInputElement;
  private setVol = document.getElementById('set-volume') as HTMLInputElement;
  private setWeather = document.getElementById('set-weather') as HTMLSelectElement;
  private setBloom = document.getElementById('set-bloom') as HTMLSelectElement;

  public selectedMode: GameMode = 'survival';
  private hitmarkerTimeout = 0;
  private vignetteAlpha = 0;

  constructor(private handlers: UIHandlers, initialSettings: GameSettings) {
    this.applySettingsToControls(initialSettings);
    this.mpServerUrl.value = loadSavedServerUrl();
    this.mpUsername.value = loadSavedUsername();
    this.bindEvents();

    // Update controls hint for coarse pointer (mobile)
    if (window.matchMedia('(pointer: coarse)').matches) {
      const hint = document.getElementById('menu-controls-hint');
      if (hint) {
        hint.textContent = 'Left Stick Move · Drag Screen Aim · Fire / Reload / Weapon Buttons on Screen';
      }
    }
  }

  private bindEvents(): void {
    const click = (id: string, fn: () => void) => {
      document.getElementById(id)?.addEventListener('click', () => {
        this.handlers.onUiClick();
        fn();
      });
    };

    click('btn-start-game', () => this.handlers.onStartGame(this.selectedMode));
    click('btn-continue', () => this.handlers.onContinueGame());
    click('btn-game-modes', () => this.modalModes.classList.remove('hidden'));
    click('btn-modes-close', () => this.modalModes.classList.add('hidden'));
    click('btn-modes-deploy', () => {
      this.modalModes.classList.add('hidden');
      this.handlers.onStartGame(this.selectedMode);
    });
    click('btn-multiplayer', () => this.openMultiplayerModal());
    click('btn-mp-close', () => {
      this.closeMultiplayerModal();
      this.handlers.onMpCloseLobby();
    });
    click('btn-mp-create', () => {
      this.setMultiplayerNotice(null);
      const mpMode = (this.mpModeSelect.value as GameMode) || 'survival';
      this.handlers.onMpCreateRoom(this.mpServerUrl.value, this.mpUsername.value, mpMode);
    });
    click('btn-mp-join', () => {
      this.setMultiplayerNotice(null);
      this.handlers.onMpJoinRoom(this.mpServerUrl.value, this.mpRoomCodeInput.value, this.mpUsername.value);
    });
    click('btn-mp-copy', () => {
      const code = this.mpRoomCodeDisplay.textContent?.trim() || '';
      if (!code) return;
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).catch(() => {});
      }
      this.btnMpCopy.textContent = 'COPIED!';
      window.setTimeout(() => {
        this.btnMpCopy.textContent = 'COPY CODE';
      }, 1400);
    });
    click('btn-mp-ready', () => this.handlers.onMpToggleReady());
    click('btn-mp-start', () => this.handlers.onMpStartMatch());
    click('btn-mp-leave', () => this.handlers.onMpLeaveRoom());
    click('btn-mp-res-lobby', () => this.handlers.onMpReturnLobby());
    click('btn-mp-res-menu', () => this.handlers.onReturnMenu());

    this.mpRoomCodeInput.addEventListener('input', () => {
      this.mpRoomCodeInput.value = this.mpRoomCodeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    });

    click('btn-settings', () => this.modalSettings.classList.remove('hidden'));
    click('btn-settings-close', () => {
      this.modalSettings.classList.add('hidden');
      this.emitSettings();
    });
    click('btn-exit', () => this.modalExit.classList.remove('hidden'));
    click('btn-exit-back', () => this.modalExit.classList.add('hidden'));

    click('btn-pause-hud', () => this.handlers.onPause());
    click('btn-resume', () => this.handlers.onResume());
    click('btn-pause-settings', () => this.modalSettings.classList.remove('hidden'));
    click('btn-pause-restart', () => this.handlers.onRestart());
    click('btn-pause-menu', () => this.handlers.onReturnMenu());

    click('btn-go-menu', () => this.handlers.onReturnMenu());
    click('btn-go-retry', () => this.handlers.onRestart());

    document.querySelectorAll<HTMLButtonElement>('.mode-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.handlers.onUiClick();
        const m = card.dataset.mode as GameMode;
        if (m) {
          this.selectedMode = m;
          this.menuModeBadge.textContent = m.toUpperCase();
          document.querySelectorAll('.mode-card').forEach((c) => c.classList.remove('active'));
          card.classList.add('active');
        }
      });
    });

    const onInput = () => this.emitSettings();
    this.setSens.addEventListener('input', onInput);
    this.setVol.addEventListener('input', onInput);
    this.setWeather.addEventListener('change', onInput);
    this.setBloom.addEventListener('change', onInput);
  }

  private applySettingsToControls(s: GameSettings): void {
    this.setSens.value = String(s.sensitivity);
    this.setVol.value = String(s.volume);
    this.setWeather.value = s.weather;
    this.setBloom.value = s.bloom ? 'on' : 'off';
  }

  private emitSettings(): void {
    this.handlers.onSettingsChanged({
      sensitivity: parseFloat(this.setSens.value) || 1.0,
      volume: parseFloat(this.setVol.value) || 0.8,
      weather: (this.setWeather.value as GameSettings['weather']) || 'storm',
      bloom: this.setBloom.value === 'on',
    });
  }

  public setLoadingProgress(pct: number, text: string): void {
    this.loadBarFill.style.width = `${Math.max(5, Math.min(100, pct))}%`;
    this.loadStatus.textContent = text;
  }

  public finishLoading(): void {
    this.loadingGate.setAttribute('data-gate', 'ready');
    this.loadingGate.classList.add('hidden');
  }

  public updateMenuRecords(records: RecordsData, save: SaveData | null): void {
    this.recScore.textContent = String(records.bestScore);
    this.recWave.textContent = String(records.maxWave);
    if (save) {
      this.btnContinue.disabled = false;
      this.continueTag.textContent = `${save.mode.toUpperCase()} W${save.wave}`;
    } else {
      this.btnContinue.disabled = true;
      this.continueTag.textContent = 'NO SAVE';
    }
  }

  public showMainMenu(): void {
    this.mainMenu.classList.remove('hidden');
    this.hud.classList.add('hidden');
    this.crosshair.classList.add('hidden');
    this.sniperScope.classList.remove('active');
    this.modalPause.classList.add('hidden');
    this.modalGameover.classList.add('hidden');
    this.modalMpResults.classList.add('hidden');
    this.mpTeamPanel.classList.add('hidden');
    this.mpReviveBox.classList.add('hidden');
  }

  public showPlaying(): void {
    this.mainMenu.classList.add('hidden');
    this.modalModes.classList.add('hidden');
    this.modalMultiplayer.classList.add('hidden');
    this.modalMpResults.classList.add('hidden');
    this.modalSettings.classList.add('hidden');
    this.modalPause.classList.add('hidden');
    this.modalGameover.classList.add('hidden');
    this.modalExit.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.crosshair.classList.remove('hidden');
  }

  public updateTeamPanel(visible: boolean, members: SquadMemberState[], localPlayerId: string | null): void {
    if (!visible || members.length === 0) {
      this.mpTeamPanel.classList.add('hidden');
      return;
    }
    this.mpTeamPanel.classList.remove('hidden');
    this.mpTeamList.innerHTML = '';
    for (const m of members) {
      const row = document.createElement('div');
      row.className = 'mp-mate-row';

      const head = document.createElement('div');
      head.className = 'mp-mate-head';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = m.id === localPlayerId ? `${m.username} (YOU)` : m.username;

      const statusSpan = document.createElement('span');
      if (m.dead) {
        statusSpan.className = 'mp-mate-status dead';
        statusSpan.textContent = 'KIA';
      } else if (m.downed) {
        statusSpan.className = 'mp-mate-status downed';
        statusSpan.textContent =
          m.reviveProgress > 0.02
            ? `REV ${Math.round(m.reviveProgress * 100)}%`
            : `DOWN ${Math.ceil(m.bleedout)}s`;
      } else {
        statusSpan.className = 'mp-mate-status';
        statusSpan.textContent = `${m.hp} HP`;
      }
      head.append(nameSpan, statusSpan);

      const bar = document.createElement('div');
      bar.className = 'mp-mate-bar';
      const fill = document.createElement('div');
      fill.className = 'mp-mate-fill';
      if (m.dead) {
        fill.style.width = '0%';
      } else if (m.downed) {
        const pct = m.reviveProgress > 0.02 ? m.reviveProgress * 100 : (m.bleedout / 30) * 100;
        fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
        fill.style.background = m.reviveProgress > 0.02 ? '#38bdf8' : '#ef4444';
      } else {
        fill.style.width = `${Math.max(0, Math.min(100, m.hp))}%`;
        fill.style.background = m.hp < 30 ? '#ef4444' : m.hp < 60 ? '#f59e0b' : '#22c55e';
      }
      bar.appendChild(fill);
      row.append(head, bar);
      this.mpTeamList.appendChild(row);
    }
  }

  public updateReviveBanner(opts: {
    visible: boolean;
    isDownedSelf?: boolean;
    label?: string;
    progress01?: number;
  }): void {
    if (!opts.visible) {
      this.mpReviveBox.classList.add('hidden');
      return;
    }
    this.mpReviveBox.classList.remove('hidden');
    this.mpReviveBox.classList.toggle('downed', Boolean(opts.isDownedSelf));
    this.mpReviveLabel.textContent = opts.label ?? '';
    const pct = Math.max(0, Math.min(100, Math.round((opts.progress01 ?? 0) * 100)));
    this.mpReviveFill.style.width = `${pct}%`;
  }

  public showMultiplayerResults(payload: MatchOverPayload, localPlayerId: string | null): void {
    this.hud.classList.add('hidden');
    this.crosshair.classList.add('hidden');
    this.sniperScope.classList.remove('active');
    this.modalPause.classList.add('hidden');
    this.modalGameover.classList.add('hidden');
    this.modalMpResults.classList.remove('hidden');

    const mins = Math.floor(payload.survivalSeconds / 60);
    const secs = payload.survivalSeconds % 60;
    const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    document.getElementById('mp-res-wave')!.textContent = String(payload.wave);
    document.getElementById('mp-res-time')!.textContent = timeStr;
    document.getElementById('mp-res-kills')!.textContent = String(payload.totalKills);
    document.getElementById('mp-res-score')!.textContent = String(payload.teamScore);

    const tbody = document.getElementById('mp-res-tbody')!;
    tbody.innerHTML = '';
    const sorted = [...payload.players].sort((a, b) => b.score - a.score);
    for (const p of sorted) {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.textContent = p.id === localPlayerId ? `${p.username} (YOU)` : p.username;
      const killsTd = document.createElement('td');
      killsTd.textContent = String(p.kills);
      const hsTd = document.createElement('td');
      hsTd.textContent = String(p.headshots);
      const revTd = document.createElement('td');
      revTd.textContent = String(p.revives);
      const scoreTd = document.createElement('td');
      scoreTd.textContent = String(p.score);
      tr.append(nameTd, killsTd, hsTd, revTd, scoreTd);
      tbody.appendChild(tr);
    }
  }

  public hideMultiplayerResults(): void {
    this.modalMpResults.classList.add('hidden');
  }

  public openMultiplayerModal(): void {
    this.modalMultiplayer.classList.remove('hidden');
  }

  public closeMultiplayerModal(): void {
    this.modalMultiplayer.classList.add('hidden');
  }

  public isMultiplayerModalOpen(): boolean {
    return !this.modalMultiplayer.classList.contains('hidden');
  }

  public setMultiplayerStatus(status: ConnectionStatus, detail?: string): void {
    this.mpStatusPill.classList.remove('connected', 'connecting', 'error');
    if (status === 'connected') this.mpStatusPill.classList.add('connected');
    else if (status === 'connecting') this.mpStatusPill.classList.add('connecting');
    else if (status === 'error') this.mpStatusPill.classList.add('error');
    this.mpStatusText.textContent = detail ? `${status.toUpperCase()} · ${detail}` : status.toUpperCase();
    if (this.mpStatusText.textContent.length > 34) {
      this.mpStatusText.textContent = status.toUpperCase();
    }
  }

  public setMultiplayerNotice(message: string | null, isInfo = false): void {
    if (!message) {
      this.mpNotice.classList.add('hidden');
      this.mpNotice.textContent = '';
      return;
    }
    this.mpNotice.textContent = message;
    this.mpNotice.classList.toggle('info', isInfo);
    this.mpNotice.classList.remove('hidden');
  }

  public renderMultiplayerRoom(room: RoomStatePayload | null, localPlayerId: string | null): void {
    if (!room) {
      this.mpSetupView.classList.remove('hidden');
      this.mpRoomView.classList.add('hidden');
      return;
    }

    this.mpSetupView.classList.add('hidden');
    this.mpRoomView.classList.remove('hidden');
    this.mpRoomCodeDisplay.textContent = room.code;
    this.mpRoomMeta.textContent = `${room.mode.toUpperCase()} · ${room.players.length}/${room.maxPlayers} OPERATORS`;

    const localPlayer = room.players.find((p) => p.id === localPlayerId) ?? null;
    const isHost = Boolean(localPlayer?.isHost);
    const allReady = room.players.length >= room.minPlayers && room.players.every((p) => p.ready);

    this.mpRoster.innerHTML = '';
    for (let slot = 0; slot < room.maxPlayers; slot++) {
      const player = room.players.find((p) => p.slotIndex === slot) ?? null;
      const card = document.createElement('div');
      if (player) {
        card.className = `mp-slot filled${player.ready ? ' ready' : ''}`;
        const isMe = player.id === localPlayerId;
        const left = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'mp-slot-name';
        nameEl.textContent = isMe ? `${player.username} (YOU)` : player.username;
        const metaEl = document.createElement('div');
        metaEl.className = 'mp-slot-meta';
        metaEl.textContent = `SLOT 0${slot + 1} · ${player.connected ? 'ONLINE' : 'OFFLINE'}`;
        left.append(nameEl, metaEl);

        const badges = document.createElement('div');
        badges.className = 'mp-badges';
        if (player.isHost) {
          const bHost = document.createElement('span');
          bHost.className = 'mp-badge host';
          bHost.textContent = 'HOST';
          badges.appendChild(bHost);
        }
        const bReady = document.createElement('span');
        bReady.className = `mp-badge ${player.ready ? 'ready' : 'not-ready'}`;
        bReady.textContent = player.ready ? 'READY' : 'WAIT';
        badges.appendChild(bReady);

        card.append(left, badges);
      } else {
        card.className = 'mp-slot empty';
        const left = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'mp-slot-name';
        nameEl.textContent = 'OPEN SLOT';
        const metaEl = document.createElement('div');
        metaEl.className = 'mp-slot-meta';
        metaEl.textContent = `SLOT 0${slot + 1} · SHARE ROOM CODE`;
        left.append(nameEl, metaEl);
        card.appendChild(left);
      }
      this.mpRoster.appendChild(card);
    }

    if (localPlayer) {
      this.btnMpReady.textContent = localPlayer.ready ? 'Unready' : 'Ready';
      this.btnMpReady.classList.toggle('accent-green', !localPlayer.ready);
    }

    if (isHost) {
      this.btnMpStart.style.display = '';
      this.btnMpStart.disabled = !allReady || room.started;
      this.btnMpStart.textContent = room.players.length < room.minPlayers
        ? `Need ${room.minPlayers}+ Players`
        : !allReady
        ? 'Waiting for Ready'
        : 'Start Match';
    } else {
      this.btnMpStart.style.display = 'none';
    }
  }

  public showPaused(): void {
    this.modalPause.classList.remove('hidden');
  }

  public showGameOver(victory: boolean, mode: GameMode, score: number, wave: number, kills: number, headshots: number): void {
    this.hud.classList.add('hidden');
    this.crosshair.classList.add('hidden');
    this.sniperScope.classList.remove('active');
    this.modalPause.classList.add('hidden');
    this.modalGameover.classList.remove('hidden');
    document.getElementById('go-title')!.textContent = victory ? 'PROTOCOL COMPLETE' : 'OPERATOR DOWN';
    document.getElementById('go-subtitle')!.textContent = victory
      ? 'Quarantine Sector 07 neutralized. Extraction inbound.'
      : 'The quarantine zone claimed another survivor.';
    document.getElementById('go-mode')!.textContent = mode.toUpperCase();
    document.getElementById('go-score')!.textContent = String(score);
    document.getElementById('go-wave')!.textContent = String(wave);
    document.getElementById('go-kills')!.textContent = String(kills);
    document.getElementById('go-headshots')!.textContent = String(headshots);
  }

  public flashHitmarker(isCrit: boolean): void {
    this.hitmarker.classList.remove('crit');
    if (isCrit) this.hitmarker.classList.add('crit');
    this.hitmarker.classList.add('show');
    window.clearTimeout(this.hitmarkerTimeout);
    this.hitmarkerTimeout = window.setTimeout(() => {
      this.hitmarker.classList.remove('show');
    }, 130);
  }

  public flashDamage(amount: number): void {
    this.vignetteAlpha = Math.min(0.95, this.vignetteAlpha + amount * 0.025 + 0.35);
    this.damageVignette.style.opacity = String(this.vignetteAlpha);
  }

  public pushKillfeed(text: string, isHeadshot: boolean): void {
    const el = document.createElement('div');
    el.className = isHeadshot ? 'kill-item hs' : 'kill-item';
    el.textContent = text;
    this.killfeed.prepend(el);
    while (this.killfeed.children.length > 4) {
      this.killfeed.lastElementChild?.remove();
    }
    window.setTimeout(() => el.remove(), 3500);
  }

  public setPrompt(text: string | null): void {
    if (!text) {
      this.promptBanner.classList.add('hidden');
    } else {
      this.promptBanner.textContent = text;
      this.promptBanner.classList.remove('hidden');
    }
  }

  public updateHud(
    dt: number,
    data: {
      hp: number;
      stamina: number;
      crouching: boolean;
      sprinting: boolean;
      grenades: number;
      kills: number;
      wave: number;
      hostiles: number;
      score: number;
      envLabel: string;
      objectiveKicker: string;
      objectiveText: string;
      weapon: WeaponSpec;
      mag: number;
      reserve: number;
      upgradeLevel: number;
      isReloading: boolean;
      isScoped: boolean;
      boss: ZombieEntity | null;
      playerX: number;
      playerZ: number;
      playerYaw: number;
      zombies: ZombieEntity[];
      pickups: PickupItem[];
      landmarks: LandmarkZone[];
      objectivePos: { x: number; z: number } | null;
      remotePeers?: MinimapPeer[];
    }
  ): void {
    // Decay damage vignette
    if (this.vignetteAlpha > 0) {
      this.vignetteAlpha = Math.max(0, this.vignetteAlpha - dt * 1.8);
      this.damageVignette.style.opacity = String(this.vignetteAlpha);
    }

    this.hudHp.textContent = String(Math.ceil(data.hp));
    this.hpFill.style.width = `${Math.max(0, Math.min(100, data.hp))}%`;
    this.hpFill.style.background =
      data.hp < 30
        ? 'linear-gradient(90deg, #b91c1c, #ef4444)'
        : data.hp < 60
        ? 'linear-gradient(90deg, #d97706, #f59e0b)'
        : 'linear-gradient(90deg, #16a34a, #22c55e)';

    this.staminaFill.style.width = `${Math.max(0, Math.min(100, data.stamina))}%`;
    this.hudStance.textContent = data.crouching ? 'CROUCHING' : data.sprinting ? 'SPRINTING' : 'STANDING';
    this.hudGrenades.textContent = String(data.grenades);
    this.hudKills.textContent = String(data.kills);
    this.hudWave.textContent = String(data.wave);
    this.hudHostiles.textContent = String(data.hostiles);
    this.hudScore.textContent = String(data.score);
    this.hudEnv.textContent = data.envLabel;
    this.objKicker.textContent = data.objectiveKicker;
    this.objText.textContent = data.objectiveText;

    const upgTag = data.upgradeLevel > 1 ? ` +${data.upgradeLevel - 1}` : '';
    this.hudWeaponName.textContent = `${data.weapon.name}${upgTag}`;
    this.hudReloadState.textContent = data.isReloading
      ? 'RELOADING...'
      : data.weapon.isMelee
      ? 'MELEE'
      : data.mag === 0
      ? 'PRESS [R]'
      : 'READY';
    this.ammoMag.textContent = data.weapon.isMelee ? 'INF' : String(data.mag);
    this.ammoMag.classList.toggle('low', !data.weapon.isMelee && data.mag <= Math.ceil(data.weapon.magSize * 0.25));
    this.ammoRes.textContent = data.weapon.isMelee ? '' : `/ ${data.reserve}`;

    for (const el of this.weaponSlots) {
      el.classList.toggle('active', Number(el.dataset.slot) === data.weapon.slot);
    }

    this.sniperScope.classList.toggle('active', data.isScoped);
    this.crosshair.classList.toggle('hidden', data.isScoped);

    // Boss health bar
    if (data.boss) {
      this.bossBarWrap.classList.remove('hidden');
      const pct = Math.max(0, Math.round((data.boss.hp / data.boss.maxHp) * 100));
      this.bossHpFill.style.width = `${pct}%`;
      this.bossHpPct.textContent = `${pct}%`;
    } else {
      this.bossBarWrap.classList.add('hidden');
    }

    // Draw Tactical Radar Minimap
    this.drawMinimap(
      data.playerX,
      data.playerZ,
      data.playerYaw,
      data.zombies,
      data.pickups,
      data.landmarks,
      data.objectivePos,
      data.remotePeers ?? []
    );
  }

  private drawMinimap(
    px: number,
    pz: number,
    yaw: number,
    zombies: ZombieEntity[],
    pickups: PickupItem[],
    landmarks: LandmarkZone[],
    objectivePos: { x: number; z: number } | null,
    remotePeers: MinimapPeer[]
  ): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 1.08; // pixels per meter (covers ~60m radius)

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 13, 20, 0.92)';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();

    // Rotate radar relative to player heading
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const toRadar = (wx: number, wz: number) => {
      const dx = wx - px;
      const dz = wz - pz;
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      return { x: cx + rx * scale, y: cy + rz * scale };
    };

    // Landmarks
    for (const lm of landmarks) {
      const p = toRadar(lm.x, lm.z);
      ctx.fillStyle = lm.color;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(p.x - 6, p.y - 6, 12, 12);
      ctx.globalAlpha = 1.0;
    }

    // Active Pickups
    for (const pk of pickups) {
      if (!pk.active) continue;
      const p = toRadar(pk.x, pk.z);
      if (p.x < 4 || p.x > w - 4 || p.y < 4 || p.y > h - 4) continue;
      ctx.fillStyle = pk.type === 'health' ? '#22c55e' : pk.type === 'upgrade' ? '#38bdf8' : '#f59e0b';
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }

    // Objective Marker (clamped to radar edge if far)
    if (objectivePos) {
      const p = toRadar(objectivePos.x, objectivePos.z);
      const ox = Math.max(8, Math.min(w - 8, p.x));
      const oy = Math.max(8, Math.min(h - 8, p.y));
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ox, oy, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Zombie blips
    for (const z of zombies) {
      if (z.dead) continue;
      const p = toRadar(z.root.position.x, z.root.position.z);
      if (p.x < 3 || p.x > w - 3 || p.y < 3 || p.y > h - 3) continue;
      ctx.fillStyle = z.type === 'boss' ? '#ff0055' : z.type === 'tank' ? '#f97316' : '#ef4444';
      ctx.beginPath();
      ctx.arc(p.x, p.y, z.type === 'boss' ? 4.2 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Remote squadmate blips (clamped near radar edge so teammates stay trackable)
    for (const peer of remotePeers) {
      const p = toRadar(peer.x, peer.z);
      const pxClamped = Math.max(6, Math.min(w - 6, p.x));
      const pyClamped = Math.max(6, Math.min(h - 6, p.y));
      ctx.fillStyle = peer.downed ? '#ef4444' : peer.color;
      ctx.beginPath();
      ctx.arc(pxClamped, pyClamped, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Player chevron at center facing UP
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 4.5, cy + 5);
    ctx.lineTo(cx + 4.5, cy + 5);
    ctx.closePath();
    ctx.fill();
  }
}
