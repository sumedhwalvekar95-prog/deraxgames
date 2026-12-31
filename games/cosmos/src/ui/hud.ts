import { setTouchControls } from '@pillowfort/web-kit/platform';
import type {
  EndingId,
  GameMode,
  GraphicsPreset,
  GraphicsSettings,
  InventoryState,
  MissionProgress,
  PlanetId,
  PlayerStats,
  PuzzleId,
  ShipSystemKey,
  SuitCustomization,
  SuitDesignId,
  UpgradeLevels,
  VisorStyleId,
} from '../types';
import type { SpaceWorld } from '../world/spaceWorld';
import { PLANET_DEFS, getPlanetDef } from '../world/planetsData';
import { SUIT_DESIGNS, VISOR_STYLES } from '../systems/suitCustomization';
import { AUDIO_LOGS, ENDINGS, PUZZLE_DEFS } from '../systems/storySystem';
import type { SfxKey } from '../systems/audio';

export interface HudCallbacks {
  onStart: () => void;
  onSkipCinematic: () => void;
  onToggleView: () => void;
  onToggleMute: () => boolean;
  onInteractClick: () => void;
  onBuyUpgrade: (key: keyof UpgradeLevels) => void;
  onRepairSystem: (key: ShipSystemKey) => void;
  onCraftItem: (item: keyof InventoryState) => void;
  onUseItem: (item: keyof InventoryState) => void;
  onPlayAudioLog: (audioKey: SfxKey) => void;
  onWarpToPlanet: (planetId: PlanetId) => void;
  onUpdateSuit: (suit: SuitCustomization) => void;
  onSelectGraphicsPreset: (preset: GraphicsPreset) => void;
  onUpdateGraphics: (partial: Partial<GraphicsSettings>) => void;
  onPuzzleSolved: (puzzleId: PuzzleId) => void;
  onSelectEnding: (endingId: EndingId) => void;
  onReturnFromEnding: () => void;
  onRestart: () => void;
  onLookDrag: (dx: number, dy: number) => void;
}

const UPGRADE_DEFS: Array<{
  key: keyof UpgradeLevels;
  name: string;
  desc: string;
  oreCost: number;
  crystalCost: number;
  maxLevel: number;
}> = [
  { key: 'hull', name: 'TITANIUM HULL PLATING', desc: '+35 Max Hull & Suit Protection per level', oreCost: 4, crystalCost: 0, maxLevel: 4 },
  { key: 'scanner', name: 'QUANTUM RESONANCE SCANNER', desc: '+35% Deep-Space Scan Range & Ore Extraction Yield', oreCost: 4, crystalCost: 1, maxLevel: 4 },
  { key: 'thrusters', name: 'ION THRUSTER EFFICIENCY', desc: '+25% Cruise/Boost Speed & -20% Fuel Burn', oreCost: 4, crystalCost: 1, maxLevel: 4 },
  { key: 'oxygen', name: 'EVA LIFE-SUPPORT TANK', desc: '+40% Oxygen Capacity on Hostile Worlds', oreCost: 3, crystalCost: 1, maxLevel: 4 },
];

const SYSTEM_REPAIR_DEFS: Array<{
  key: ShipSystemKey;
  name: string;
  desc: string;
  oreCost: number;
  crystalCost: number;
}> = [
  { key: 'power', name: 'WARP REACTOR & POWER GRID', desc: 'Stops blackouts & flickers, restores full ship lighting & energy regen, unseals Memory Vault.', oreCost: 3, crystalCost: 0 },
  { key: 'lifeSupport', name: 'O2 SCRUBBERS & MEDBAY', desc: 'Doubles onboard O2 & health regeneration and stabilizes cabin atmosphere.', oreCost: 2, crystalCost: 0 },
  { key: 'comms', name: 'DEEP-SPACE COMMS ARRAY', desc: 'Clears CCTV static and boosts signal decryption from abandoned worlds.', oreCost: 3, crystalCost: 0 },
  { key: 'engines', name: 'MAIN ION THRUSTERS', desc: 'Stops bridge hull sparks and restores full flight speed & fuel efficiency.', oreCost: 4, crystalCost: 1 },
];

const CRAFT_DEFS: Array<{
  key: keyof InventoryState;
  name: string;
  desc: string;
  oreCost: number;
  crystalCost: number;
}> = [
  { key: 'medkits', name: 'TRAUMA MEDKIT', desc: 'Restores +45 HP and heals INJURED status.', oreCost: 2, crystalCost: 0 },
  { key: 'o2Canisters', name: 'O2 CANISTER', desc: 'Instantly refills +60 Oxygen during EVA.', oreCost: 1, crystalCost: 0 },
  { key: 'suitPatches', name: 'NANO SUIT PATCH', desc: 'Repairs +55% EVA Suit Durability.', oreCost: 2, crystalCost: 0 },
  { key: 'rations', name: 'NUTRIENT RATION & H2O', desc: 'Restores +50% Food & Hydration.', oreCost: 1, crystalCost: 0 },
  { key: 'powerCells', name: 'FUSION POWER CELL', desc: 'Restores +50% Ship Energy & +30% Fuel.', oreCost: 2, crystalCost: 1 },
];

const LED_PALETTE = ['#38f0ff', '#ffb240', '#38f29c', '#ff4268', '#b86cff'];
const CAM_NAMES = [
  'CAM 01 // CRYOGENIC BRIDGE',
  'CAM 02 // RESEARCH & REACTOR LAB',
  'CAM 03 // SEALED MEMORY VAULT',
  'CAM 04 // EXTERIOR HULL',
];

export class HudController {
  private visorFx = document.getElementById('visor-fx-overlay')!;
  private titleOverlay = document.getElementById('title-overlay')!;
  private btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  private cinematicFlash = document.getElementById('cinematic-flash')!;
  private cinematicBlackout = document.getElementById('cinematic-blackout')!;
  private cinematicCryo = document.getElementById('cinematic-cryo-readout')!;
  private cinematicTitleCard = document.getElementById('cinematic-title-card')!;
  private cinematicBar = document.getElementById('cinematic-bar')!;
  private cinematicStage = document.getElementById('cinematic-stage')!;
  private cinematicCaption = document.getElementById('cinematic-caption')!;
  private hudLayer = document.getElementById('hud-layer')!;
  private reticleWrap = document.getElementById('reticle-wrap')!;
  private reticleRing = document.getElementById('reticle-ring')!;
  private interactPrompt = document.getElementById('interact-prompt') as HTMLButtonElement;
  private missionList = document.getElementById('mission-list')!;
  private hudScore = document.getElementById('hud-score')!;
  private hudMode = document.getElementById('hud-mode')!;
  private hudControls = document.getElementById('hud-controls')!;
  private barHp = document.getElementById('bar-hp')!;
  private valHp = document.getElementById('val-hp')!;
  private barO2 = document.getElementById('bar-o2')!;
  private valO2 = document.getElementById('val-o2')!;
  private barFuel = document.getElementById('bar-fuel')!;
  private valFuel = document.getElementById('val-fuel')!;
  private barSuit = document.getElementById('bar-suit')!;
  private valSuit = document.getElementById('val-suit')!;
  private barPwr = document.getElementById('bar-pwr')!;
  private valPwr = document.getElementById('val-pwr')!;
  private valRations = document.getElementById('val-rations')!;
  private valInjury = document.getElementById('val-injury')!;
  private valOre = document.getElementById('val-ore')!;
  private valCrystals = document.getElementById('val-crystals')!;
  private valSpeed = document.getElementById('val-speed')!;
  private commsBanner = document.getElementById('comms-banner')!;
  private commsSpeaker = document.getElementById('comms-speaker')!;
  private commsText = document.getElementById('comms-text')!;
  private mapModal = document.getElementById('map-modal')!;
  private mapCanvas = document.getElementById('starmap-canvas') as HTMLCanvasElement;
  private planetWarpGrid = document.getElementById('planet-warp-grid')!;
  private upgradeModal = document.getElementById('upgrade-modal')!;
  private upgradeGrid = document.getElementById('upgrade-grid')!;
  private upgOre = document.getElementById('upg-ore')!;
  private upgCrystals = document.getElementById('upg-crystals')!;
  private cameraModal = document.getElementById('camera-modal')!;
  private cctvCanvas = document.getElementById('cctv-canvas') as HTMLCanvasElement;
  private cctvStatus = document.getElementById('cctv-status')!;
  private logsModal = document.getElementById('logs-modal')!;
  private logsSummary = document.getElementById('logs-summary')!;
  private logsList = document.getElementById('logs-list')!;
  private suitModal = document.getElementById('suit-modal')!;
  private suitDesignGrid = document.getElementById('suit-design-grid')!;
  private visorBtnRow = document.getElementById('visor-btn-row')!;
  private ledSwatchRow = document.getElementById('led-swatch-row')!;
  private graphicsModal = document.getElementById('graphics-modal')!;
  private gfxPresets = document.getElementById('gfx-presets')!;

  // New Puzzle, Archive Choice, and Ending Overlays
  private puzzleModal = document.getElementById('puzzle-modal')!;
  private puzzleTitle = document.getElementById('puzzle-title')!;
  private puzzleSubtitle = document.getElementById('puzzle-subtitle')!;
  private puzzleCanvas = document.getElementById('puzzle-canvas') as HTMLCanvasElement;
  private puzS1 = document.getElementById('puz-s1') as HTMLInputElement;
  private puzS2 = document.getElementById('puz-s2') as HTMLInputElement;
  private puzS3 = document.getElementById('puz-s3') as HTMLInputElement;
  private puzV1 = document.getElementById('puz-v1')!;
  private puzV2 = document.getElementById('puz-v2')!;
  private puzV3 = document.getElementById('puz-v3')!;
  private puzzleMatchLabel = document.getElementById('puzzle-match-label')!;
  private btnPuzzleLock = document.getElementById('btn-puzzle-lock') as HTMLButtonElement;

  private archiveChoiceModal = document.getElementById('archive-choice-modal')!;
  private endingChoiceGrid = document.getElementById('ending-choice-grid')!;

  private endingOverlay = document.getElementById('ending-overlay')!;
  private endCode = document.getElementById('end-code')!;
  private endTitle = document.getElementById('end-title')!;
  private endTagline = document.getElementById('end-tagline')!;
  private endEpilogue = document.getElementById('end-epilogue')!;
  private endStats = document.getElementById('end-stats')!;

  private gameoverOverlay = document.getElementById('gameover-overlay')!;
  private goKicker = document.getElementById('go-kicker')!;
  private goTitle = document.getElementById('go-title')!;
  private goDesc = document.getElementById('go-desc')!;
  private btnMute = document.getElementById('btn-mute') as HTMLButtonElement;

  private callbacks: HudCallbacks;
  private commsTimer = 0;
  public mapOpen = false;
  public upgradesOpen = false;
  public camerasOpen = false;
  public logsOpen = false;
  public suitOpen = false;
  public graphicsOpen = false;
  public puzzleOpen = false;
  public archiveChoiceOpen = false;
  private activePuzzleId: PuzzleId | null = null;
  private engTab: 'repairs' | 'upgrades' | 'craft' = 'repairs';
  private activeCamIdx = 0;
  private cctvTime = 0;
  private isCoarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  private currentSuit: SuitCustomization = { design: 'vanguard', visor: 'clear', ledColor: '#38f0ff' };

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.btnStart.addEventListener('click', () => callbacks.onStart());
    document.getElementById('btn-skip-cinematic')!.addEventListener('click', () => callbacks.onSkipCinematic());
    document.getElementById('btn-view')!.addEventListener('click', () => callbacks.onToggleView());
    document.getElementById('btn-map')!.addEventListener('click', () => this.toggleMap());
    document.getElementById('btn-close-map')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-upgrades')!.addEventListener('click', () => this.toggleUpgrades());
    document.getElementById('btn-close-upgrades')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-cameras')!.addEventListener('click', () => this.toggleCameras());
    document.getElementById('btn-close-cameras')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-logs')!.addEventListener('click', () => this.toggleLogs());
    document.getElementById('btn-close-logs')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-suit')!.addEventListener('click', () => this.toggleSuit());
    document.getElementById('btn-close-suit')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-graphics')!.addEventListener('click', () => this.toggleGraphics());
    document.getElementById('btn-close-graphics')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-close-puzzle')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-close-archive')!.addEventListener('click', () => this.closeAllModals());
    document.getElementById('btn-end-return')!.addEventListener('click', () => callbacks.onReturnFromEnding());
    document.getElementById('btn-end-replay')!.addEventListener('click', () => callbacks.onRestart());

    // Engineering tabs
    const setEngTab = (tab: 'repairs' | 'upgrades' | 'craft') => {
      this.engTab = tab;
      document.getElementById('tab-repairs')!.classList.toggle('active', tab === 'repairs');
      document.getElementById('tab-upgrades')!.classList.toggle('active', tab === 'upgrades');
      document.getElementById('tab-craft')!.classList.toggle('active', tab === 'craft');
    };
    document.getElementById('tab-repairs')!.addEventListener('click', () => setEngTab('repairs'));
    document.getElementById('tab-upgrades')!.addEventListener('click', () => setEngTab('upgrades'));
    document.getElementById('tab-craft')!.addEventListener('click', () => setEngTab('craft'));

    // Security Camera switcher tabs
    const camTabs = document.getElementById('cam-feed-tabs')!.querySelectorAll('button');
    camTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCamIdx = Number((btn as HTMLElement).dataset.cam || 0);
        camTabs.forEach((b, i) => b.classList.toggle('active', i === this.activeCamIdx));
      });
    });

    // Puzzle sliders
    const onSlider = () => this.evaluatePuzzleSliders();
    this.puzS1.addEventListener('input', onSlider);
    this.puzS2.addEventListener('input', onSlider);
    this.puzS3.addEventListener('input', onSlider);
    this.btnPuzzleLock.addEventListener('click', () => {
      if (!this.activePuzzleId) return;
      const solvedId = this.activePuzzleId;
      this.closeAllModals();
      this.callbacks.onPuzzleSolved(solvedId);
    });

    this.btnMute.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.btnMute.textContent = muted ? 'AUDIO OFF' : 'AUDIO ON';
    });
    this.interactPrompt.addEventListener('click', () => callbacks.onInteractClick());
    document.getElementById('btn-restart')!.addEventListener('click', () => callbacks.onRestart());

    this.buildPlanetWarpGrid();
    this.bindGraphicsControls();
  }

  get anyModalOpen(): boolean {
    return (
      this.mapOpen ||
      this.upgradesOpen ||
      this.camerasOpen ||
      this.logsOpen ||
      this.suitOpen ||
      this.graphicsOpen ||
      this.puzzleOpen ||
      this.archiveChoiceOpen
    );
  }

  closeAllModals(): void {
    this.mapOpen = false;
    this.upgradesOpen = false;
    this.camerasOpen = false;
    this.logsOpen = false;
    this.suitOpen = false;
    this.graphicsOpen = false;
    this.puzzleOpen = false;
    this.archiveChoiceOpen = false;
    this.activePuzzleId = null;
    this.mapModal.classList.add('hidden');
    this.upgradeModal.classList.add('hidden');
    this.cameraModal.classList.add('hidden');
    this.logsModal.classList.add('hidden');
    this.suitModal.classList.add('hidden');
    this.graphicsModal.classList.add('hidden');
    this.puzzleModal.classList.add('hidden');
    this.archiveChoiceModal.classList.add('hidden');
  }

  setReady(): void {
    this.btnStart.disabled = false;
    this.btnStart.dataset.gate = 'ready';
    this.btnStart.textContent = 'BEGIN THE LAST MEMORY';
  }

  setBigBangEffects(
    flashAlpha: number,
    titleAlpha: number,
    blackoutAlpha = 0,
    cryoText: string | null = null,
    stageLabel?: string,
  ): void {
    this.cinematicFlash.style.opacity = String(Math.max(0, Math.min(1, flashAlpha)));
    this.cinematicBlackout.style.opacity = String(Math.max(0, Math.min(1, blackoutAlpha)));
    this.cinematicTitleCard.style.opacity = String(Math.max(0, Math.min(1, titleAlpha)));
    if (cryoText) {
      this.cinematicCryo.textContent = cryoText;
      this.cinematicCryo.style.opacity = '1';
    } else {
      this.cinematicCryo.style.opacity = '0';
    }
    if (stageLabel) {
      this.cinematicStage.textContent = stageLabel;
    }
  }

  setVisorEffects(injured: boolean, glitchIntensity: number): void {
    this.visorFx.classList.toggle('injured', injured);
    this.visorFx.classList.toggle('glitch', glitchIntensity > 0.22);
  }

  setMode(mode: GameMode, activePlanetId: PlanetId = 'earth'): void {
    this.titleOverlay.classList.toggle('hidden', mode !== 'title');
    const isCinematic = mode === 'cinematic' || mode === 'landing_sequence';
    this.cinematicBar.classList.toggle('hidden', !isCinematic);
    if (!isCinematic) {
      this.setBigBangEffects(0, 0, 0, null);
    }

    const playing = mode === 'ship_interior' || mode === 'space_flight' || mode === 'planet_surface';
    this.hudLayer.classList.toggle('hidden', !playing);
    this.reticleWrap.classList.toggle('hidden', !playing);
    this.gameoverOverlay.classList.toggle('hidden', mode !== 'gameover');
    this.endingOverlay.classList.toggle('hidden', mode !== 'ending');
    this.reticleRing.classList.toggle('flight', mode === 'space_flight');

    if (!playing) {
      this.setInteractPrompt(null);
      this.closeAllModals();
      setTouchControls(null);
      return;
    }

    const pDef = getPlanetDef(activePlanetId);

    if (mode === 'ship_interior') {
      this.hudMode.textContent = 'LOC 1 // RESEARCH VESSEL';
      this.hudControls.textContent = this.isCoarse
        ? 'Pad Move · Drag Look · Tap Interact'
        : 'WASD Walk · E Interact · K CCTV · L Archive · U Eng · M Map · V Cam · C Suit';
      setTouchControls({
        dpad: 'wasd',
        a: { label: 'JUMP', key: 'Space' },
        b: { label: 'ACT', key: 'KeyE' },
        x: { label: 'CAM', key: 'KeyV' },
        look: this.callbacks.onLookDrag,
      });
    } else if (mode === 'space_flight') {
      this.hudMode.textContent = 'DEEP SPACE // ARCHIVE SIGNAL';
      this.hudControls.textContent = this.isCoarse
        ? 'Pad Thrust · Drag Look · SCAN / BOOST / ACT'
        : 'W/S Thrust · A/D Strafe · Shift Boost · F / LMB Quantum Scan · M Star Map · B Vessel';
      setTouchControls({
        dpad: 'wasd',
        a: { label: 'SCAN', key: 'KeyF' },
        b: { label: 'BOOST', key: 'ShiftLeft' },
        x: { label: 'ACT', key: 'KeyE' },
        y: { label: 'SHIP', key: 'KeyB' },
        look: this.callbacks.onLookDrag,
      });
    } else if (mode === 'planet_surface') {
      this.hudMode.textContent = pDef.storyTag ? `${pDef.storyTag} // ${pDef.name}` : pDef.name;
      this.hudControls.textContent = this.isCoarse
        ? 'Pad Move · Drag Look · JUMP / ACT'
        : 'WASD Move · Shift Sprint · Space Jump · E Terminal / Puzzle / Board · L Archive';
      setTouchControls({
        dpad: 'wasd',
        a: { label: 'JUMP', key: 'Space' },
        b: { label: 'ACT', key: 'KeyE' },
        x: { label: 'CAM', key: 'KeyV' },
        look: this.callbacks.onLookDrag,
      });
    }
  }

  setCinematicCaption(text: string, stageLabel?: string): void {
    this.cinematicCaption.textContent = text;
    if (stageLabel) this.cinematicStage.textContent = stageLabel;
  }

  showComms(speaker: string, text: string, duration = 6.0, eerie = false): void {
    this.commsSpeaker.textContent = speaker;
    this.commsText.textContent = text;
    this.commsBanner.classList.toggle('eerie', eerie);
    this.commsBanner.classList.remove('hidden');
    this.commsTimer = duration;
  }

  setInteractPrompt(label: string | null): void {
    if (!label) {
      this.interactPrompt.classList.add('hidden');
    } else {
      this.interactPrompt.textContent = label;
      this.interactPrompt.classList.remove('hidden');
    }
  }

  toggleMap(): void {
    const next = !this.mapOpen;
    this.closeAllModals();
    this.mapOpen = next;
    this.mapModal.classList.toggle('hidden', !next);
  }

  toggleUpgrades(): void {
    const next = !this.upgradesOpen;
    this.closeAllModals();
    this.upgradesOpen = next;
    this.upgradeModal.classList.toggle('hidden', !next);
  }

  setUpgradesOpen(open: boolean): void {
    this.closeAllModals();
    this.upgradesOpen = open;
    this.upgradeModal.classList.toggle('hidden', !open);
  }

  toggleCameras(): void {
    const next = !this.camerasOpen;
    this.closeAllModals();
    this.camerasOpen = next;
    this.cameraModal.classList.toggle('hidden', !next);
  }

  setCamerasOpen(open: boolean): void {
    this.closeAllModals();
    this.camerasOpen = open;
    this.cameraModal.classList.toggle('hidden', !open);
  }

  toggleLogs(): void {
    const next = !this.logsOpen;
    this.closeAllModals();
    this.logsOpen = next;
    this.logsModal.classList.toggle('hidden', !next);
  }

  setLogsOpen(open: boolean): void {
    this.closeAllModals();
    this.logsOpen = open;
    this.logsModal.classList.toggle('hidden', !open);
  }

  toggleSuit(): void {
    const next = !this.suitOpen;
    this.closeAllModals();
    this.suitOpen = next;
    this.suitModal.classList.toggle('hidden', !next);
    if (next) this.renderSuitCustomizer(this.currentSuit);
  }

  setSuitOpen(open: boolean): void {
    this.closeAllModals();
    this.suitOpen = open;
    this.suitModal.classList.toggle('hidden', !open);
    if (open) this.renderSuitCustomizer(this.currentSuit);
  }

  toggleGraphics(): void {
    const next = !this.graphicsOpen;
    this.closeAllModals();
    this.graphicsOpen = next;
    this.graphicsModal.classList.toggle('hidden', !next);
  }

  openPuzzle(puzzleId: PuzzleId): void {
    const def = PUZZLE_DEFS[puzzleId];
    if (!def) return;
    this.closeAllModals();
    this.activePuzzleId = puzzleId;
    this.puzzleOpen = true;
    this.puzzleTitle.textContent = def.title;
    this.puzzleSubtitle.textContent = `${def.location} — ${def.subtitle}`;
    // Initialize sliders away from targets so player actively tunes them
    this.puzS1.value = String(((def.targets[0] + 28) % 75) + 12);
    this.puzS2.value = String(((def.targets[1] + 34) % 75) + 12);
    this.puzS3.value = String(((def.targets[2] + 22) % 75) + 12);
    this.puzzleModal.classList.remove('hidden');
    this.evaluatePuzzleSliders();
  }

  private evaluatePuzzleSliders(): void {
    if (!this.activePuzzleId) return;
    const def = PUZZLE_DEFS[this.activePuzzleId];
    const v1 = Number(this.puzS1.value);
    const v2 = Number(this.puzS2.value);
    const v3 = Number(this.puzS3.value);
    this.puzV1.textContent = `${v1} Hz`;
    this.puzV2.textContent = `${v2}°`;
    this.puzV3.textContent = `${v3}%`;

    const err =
      Math.abs(v1 - def.targets[0]) +
      Math.abs(v2 - def.targets[1]) +
      Math.abs(v3 - def.targets[2]);
    const matchPct = Math.max(0, Math.min(100, Math.round(100 - err * 1.15)));
    this.puzzleMatchLabel.textContent = `SIGNAL MATCH: ${matchPct}% ${matchPct >= 90 ? '— HARMONIC LOCK READY!' : '(Align cyan wave onto gold target)'}`;
    this.puzzleMatchLabel.style.color = matchPct >= 90 ? 'var(--green)' : 'var(--amber)';
    this.btnPuzzleLock.disabled = matchPct < 90;
  }

  private renderPuzzleCanvas(): void {
    if (!this.activePuzzleId) return;
    const ctx = this.puzzleCanvas.getContext('2d');
    if (!ctx) return;
    const def = PUZZLE_DEFS[this.activePuzzleId];
    const w = this.puzzleCanvas.width;
    const h = this.puzzleCanvas.height;
    const t = this.cctvTime;

    ctx.fillStyle = '#040b16';
    ctx.fillRect(0, 0, w, h);

    // Subtle oscilloscope grid
    ctx.strokeStyle = 'rgba(56, 208, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 34) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    const drawWave = (f: number, p: number, amp: number, color: string, dashed: boolean) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 2.2 : 2.8;
      if (dashed) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const u = x / w;
        const y =
          h * 0.5 +
          Math.sin(u * (2.5 + f * 0.12) * Math.PI + p * 0.08 + t * 2.4) * (18 + amp * 0.45) +
          Math.sin(u * 9.0 - t * 1.6) * 8;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    // Gold target wave vs player's cyan wave
    drawWave(def.targets[0], def.targets[1], def.targets[2], 'rgba(255, 212, 104, 0.78)', true);
    drawWave(Number(this.puzS1.value), Number(this.puzS2.value), Number(this.puzS3.value), '#38e8ff', false);
  }

  openArchiveChoice(missions: MissionProgress): void {
    this.closeAllModals();
    this.archiveChoiceOpen = true;
    this.archiveChoiceModal.classList.remove('hidden');
    this.endingChoiceGrid.innerHTML = '';

    const truthReady = missions.truthUncovered || missions.logsDiscovered.length >= 4;
    const order: EndingId[] = ['preserve', 'break', 'final_memory'];
    for (const eid of order) {
      const def = ENDINGS[eid];
      const locked = Boolean(def.requiresTruth && !truthReady);
      const card = document.createElement('div');
      card.className = 'ending-card';
      card.style.borderColor = locked ? 'rgba(140, 160, 180, 0.3)' : def.accentColor;
      card.style.opacity = locked ? '0.62' : '1';
      card.innerHTML = `
        <div>
          <div style="font-family:'Audiowide',sans-serif; font-size:10px; letter-spacing:1.4px; color:${def.accentColor}; margin-bottom:4px;">${def.code}</div>
          <div style="font-family:'Audiowide',sans-serif; font-size:14px; color:#ffffff; margin-bottom:6px;">${def.title}</div>
          <div style="font-size:12px; color:var(--text-dim); line-height:1.4;">${def.description}</div>
          ${locked ? `<div style="margin-top:8px; font-size:11px; color:var(--amber);">UNLOCK: Synchronize the Identity Echo on The Memory World or recover 4 Memory Logs (${missions.logsDiscovered.length}/4).</div>` : ''}
        </div>
      `;
      const btn = document.createElement('button');
      btn.className = 'hud-btn';
      btn.style.borderColor = def.accentColor;
      btn.textContent = locked ? 'TRUTH NOT YET UNCOVERED' : `CHOOSE ${def.code.split(' ')[1]}`;
      btn.disabled = locked;
      btn.addEventListener('click', () => {
        this.closeAllModals();
        this.callbacks.onSelectEnding(eid);
      });
      card.appendChild(btn);
      this.endingChoiceGrid.appendChild(card);
    }
  }

  showEnding(endingId: EndingId, score: number, missions: MissionProgress): void {
    const def = ENDINGS[endingId];
    this.endCode.textContent = `${def.code} // PROJECT COSMOS: BEYOND THE STARS`;
    this.endCode.style.color = def.accentColor;
    this.endTitle.textContent = def.title;
    this.endTagline.textContent = def.tagline;
    this.endEpilogue.textContent = def.epilogue;
    this.endStats.textContent = `MEMORIES RECOVERED: ${missions.logsDiscovered.length}/${AUDIO_LOGS.length}  ·  PUZZLES SOLVED: ${missions.puzzlesSolved.length}/4  ·  DISCOVERY SCORE: ${score} PTS`;
    this.setMode('ending');
  }

  syncSuitState(suit: SuitCustomization): void {
    this.currentSuit = { ...suit };
    if (this.suitOpen) this.renderSuitCustomizer(this.currentSuit);
  }

  syncGraphicsUI(cfg: GraphicsSettings): void {
    this.gfxPresets.innerHTML = '';
    const presets: GraphicsPreset[] = ['low', 'medium', 'high', 'ultra', 'cinematic'];
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.className = `hud-btn${cfg.preset === p ? ' active' : ''}`;
      btn.textContent = p.toUpperCase();
      btn.addEventListener('click', () => this.callbacks.onSelectGraphicsPreset(p));
      this.gfxPresets.appendChild(btn);
    }
    (document.getElementById('gfx-tex') as HTMLSelectElement).value = cfg.textureQuality;
    (document.getElementById('gfx-shadows') as HTMLSelectElement).value = cfg.shadows;
    (document.getElementById('gfx-reflections') as HTMLSelectElement).value = cfg.reflections;
    (document.getElementById('gfx-bloom') as HTMLSelectElement).value = cfg.bloom;
    (document.getElementById('gfx-aofog') as HTMLSelectElement).value = cfg.aoFog;
    (document.getElementById('gfx-effects') as HTMLSelectElement).value = cfg.effects;
    (document.getElementById('gfx-aa') as HTMLSelectElement).value = cfg.antialias ? 'on' : 'off';
    (document.getElementById('gfx-dist') as HTMLSelectElement).value = String(cfg.drawDistance);
    (document.getElementById('gfx-res') as HTMLSelectElement).value = String(cfg.resolutionScale);
  }

  private bindGraphicsControls(): void {
    const bind = (id: string, fn: (val: string) => Partial<GraphicsSettings>) => {
      document.getElementById(id)!.addEventListener('change', (e) => {
        this.callbacks.onUpdateGraphics(fn((e.target as HTMLSelectElement).value));
      });
    };
    bind('gfx-tex', (v) => ({ textureQuality: v as GraphicsSettings['textureQuality'] }));
    bind('gfx-shadows', (v) => ({ shadows: v as GraphicsSettings['shadows'] }));
    bind('gfx-reflections', (v) => ({ reflections: v as GraphicsSettings['reflections'] }));
    bind('gfx-bloom', (v) => ({ bloom: v as GraphicsSettings['bloom'] }));
    bind('gfx-aofog', (v) => ({ aoFog: v as GraphicsSettings['aoFog'] }));
    bind('gfx-effects', (v) => ({ effects: v as GraphicsSettings['effects'] }));
    bind('gfx-aa', (v) => ({ antialias: v === 'on' }));
    bind('gfx-dist', (v) => ({ drawDistance: Number(v) }));
    bind('gfx-res', (v) => ({ resolutionScale: Number(v) }));
  }

  private buildPlanetWarpGrid(): void {
    this.planetWarpGrid.innerHTML = '';
    for (const p of PLANET_DEFS) {
      const btn = document.createElement('button');
      btn.className = 'planet-card';
      if (p.isStoryLocation) {
        btn.style.borderColor = 'rgba(255, 212, 104, 0.65)';
      }
      btn.innerHTML = `
        <div class="planet-card-name">
          <span class="planet-dot" style="background:${p.mapColor}; box-shadow:0 0 8px ${p.mapColor};"></span>
          <span>${p.name}</span>
          ${p.storyTag ? `<span class="story-badge">${p.storyTag}</span>` : ''}
        </div>
        <div class="planet-card-sub">${p.subtitle}</div>
      `;
      btn.addEventListener('click', () => {
        this.closeAllModals();
        this.callbacks.onWarpToPlanet(p.id);
      });
      this.planetWarpGrid.appendChild(btn);
    }
  }

  private renderSuitCustomizer(suit: SuitCustomization): void {
    this.suitDesignGrid.innerHTML = '';
    (Object.keys(SUIT_DESIGNS) as SuitDesignId[]).forEach((id) => {
      const def = SUIT_DESIGNS[id];
      const active = suit.design === id;
      const card = document.createElement('div');
      card.className = 'upgrade-item';
      card.style.borderColor = active ? 'var(--cyan-bright)' : '';
      card.innerHTML = `
        <div>
          <div class="upgrade-name" style="display:flex; align-items:center; gap:8px;">
            <span class="planet-dot" style="background:${def.primary}; border:2px solid ${def.accent}"></span>
            <span>${def.name}</span>
          </div>
          <div class="upgrade-desc">${def.tagline}</div>
        </div>
      `;
      const btn = document.createElement('button');
      btn.className = `hud-btn${active ? ' active' : ''}`;
      btn.textContent = active ? 'EQUIPPED' : 'EQUIP SUIT';
      btn.addEventListener('click', () => {
        const next: SuitCustomization = { ...suit, design: id, ledColor: def.defaultLed };
        this.currentSuit = next;
        this.callbacks.onUpdateSuit(next);
        this.renderSuitCustomizer(next);
      });
      card.appendChild(btn);
      this.suitDesignGrid.appendChild(card);
    });

    this.visorBtnRow.innerHTML = '';
    (Object.keys(VISOR_STYLES) as VisorStyleId[]).forEach((vId) => {
      const vDef = VISOR_STYLES[vId];
      const btn = document.createElement('button');
      btn.className = `hud-btn${suit.visor === vId ? ' active' : ''}`;
      btn.textContent = vDef.name;
      btn.addEventListener('click', () => {
        const next: SuitCustomization = { ...suit, visor: vId };
        this.currentSuit = next;
        this.callbacks.onUpdateSuit(next);
        this.renderSuitCustomizer(next);
      });
      this.visorBtnRow.appendChild(btn);
    });

    this.ledSwatchRow.innerHTML = '';
    for (const hex of LED_PALETTE) {
      const sw = document.createElement('button');
      sw.className = `led-swatch${suit.ledColor.toLowerCase() === hex.toLowerCase() ? ' active' : ''}`;
      sw.style.background = hex;
      sw.style.color = hex;
      sw.addEventListener('click', () => {
        const next: SuitCustomization = { ...suit, ledColor: hex };
        this.currentSuit = next;
        this.callbacks.onUpdateSuit(next);
        this.renderSuitCustomizer(next);
      });
      this.ledSwatchRow.appendChild(sw);
    }
  }

  showGameOver(victory: boolean, score: number, reason: string): void {
    this.goKicker.textContent = victory ? 'THE LAST MEMORY' : 'LIFE SUPPORT FAILED';
    this.goTitle.textContent = victory ? 'BEYOND THE STARS' : 'SIGNAL LOST';
    this.goDesc.textContent = `${reason} Discovery Score: ${score} PTS.`;
    this.setMode('gameover');
  }

  update(
    dt: number,
    stats: PlayerStats,
    missions: MissionProgress,
    speed: number,
    spaceWorld: SpaceWorld,
    camAnomalyActive: boolean,
  ): void {
    this.cctvTime += dt;
    if (this.commsTimer > 0) {
      this.commsTimer -= dt;
      if (this.commsTimer <= 0) {
        this.commsBanner.classList.add('hidden');
      }
    }

    const hpPct = Math.max(0, Math.min(100, Math.round((stats.hp / stats.maxHp) * 100)));
    const o2Pct = Math.max(0, Math.min(100, Math.round((stats.o2 / stats.maxO2) * 100)));
    const fuelPct = Math.max(0, Math.min(100, Math.round((stats.fuel / stats.maxFuel) * 100)));
    const suitPct = Math.max(0, Math.min(100, Math.round((stats.suitDurability / stats.maxSuitDurability) * 100)));
    const pwrPct = Math.max(0, Math.min(100, Math.round((stats.energy / stats.maxEnergy) * 100)));

    this.barHp.style.width = `${hpPct}%`;
    this.barHp.classList.toggle('low', hpPct < 30);
    this.valHp.textContent = `${hpPct}%`;

    this.barO2.style.width = `${o2Pct}%`;
    this.barO2.classList.toggle('low', o2Pct < 28);
    this.valO2.textContent = `${o2Pct}%`;

    this.barFuel.style.width = `${fuelPct}%`;
    this.barFuel.classList.toggle('low', fuelPct < 22);
    this.valFuel.textContent = `${fuelPct}%`;

    this.barSuit.style.width = `${suitPct}%`;
    this.barSuit.classList.toggle('low', suitPct < 28);
    this.valSuit.textContent = `${suitPct}%`;

    this.barPwr.style.width = `${pwrPct}%`;
    this.barPwr.classList.toggle('low', pwrPct < 25);
    this.valPwr.textContent = `${pwrPct}%`;

    this.valRations.textContent = `FOOD ${Math.round(stats.food)}% · H2O ${Math.round(stats.water)}%`;
    this.valInjury.classList.toggle('hidden', !stats.injured);

    this.valOre.textContent = String(stats.ore);
    this.valCrystals.textContent = String(stats.crystals);
    this.valSpeed.textContent = `${Math.round(speed)} m/s`;
    this.hudScore.textContent = `${stats.score} PTS`;

    const items = [
      { done: stats.systems.power, text: '1. Vessel: Restore Reactor Power [E]' },
      { done: missions.planetsVisited.includes('earth'), text: '2. Earth: Explore The Silent World [M]' },
      { done: missions.planetsVisited.includes('station'), text: '3. Forgotten Station: Unseal Lab 04' },
      { done: missions.truthUncovered, text: '4. Memory World: Uncover Voice Truth' },
      { done: missions.endingReached !== null, text: '5. The Archive: Decide Cosmic Fate' },
    ];
    let foundActive = false;
    this.missionList.innerHTML = items
      .map((item) => {
        let cls = 'mission-item';
        if (item.done) cls += ' done';
        else if (!foundActive) {
          cls += ' active';
          foundActive = true;
        }
        return `<li class="${cls}"><span class="mission-dot"></span><span>${item.text}</span></li>`;
      })
      .join('');

    if (this.mapOpen) this.renderStarMap(spaceWorld);
    if (this.upgradesOpen) this.renderEngineeringModal(stats);
    if (this.camerasOpen) this.renderSecurityCams(stats, camAnomalyActive);
    if (this.logsOpen) this.renderLogsArchive(missions);
    if (this.puzzleOpen) this.renderPuzzleCanvas();
  }

  private renderEngineeringModal(stats: PlayerStats): void {
    this.upgOre.textContent = String(stats.ore);
    this.upgCrystals.textContent = String(stats.crystals);
    this.upgradeGrid.innerHTML = '';

    if (this.engTab === 'repairs') {
      for (const def of SYSTEM_REPAIR_DEFS) {
        const repaired = stats.systems[def.key];
        const canRepair = !repaired && stats.ore >= def.oreCost && stats.crystals >= def.crystalCost;
        const card = document.createElement('div');
        card.className = `upgrade-item${repaired ? '' : ' damaged'}`;
        card.innerHTML = `
          <div>
            <div class="upgrade-name">${def.name} <span style="color:${repaired ? 'var(--green)' : 'var(--danger)'}">${repaired ? 'ONLINE' : 'DAMAGED'}</span></div>
            <div class="upgrade-desc">${def.desc}</div>
          </div>
          <div class="upgrade-footer">
            <span style="font-size:12px;color:var(--text-dim)">${repaired ? 'SYSTEM NOMINAL' : `Cost: ${def.oreCost} Ore${def.crystalCost > 0 ? `, ${def.crystalCost} Mem` : ''}`}</span>
          </div>
        `;
        const btn = document.createElement('button');
        btn.className = 'hud-btn';
        btn.textContent = repaired ? 'REPAIRED' : 'REPAIR';
        btn.disabled = !canRepair;
        btn.style.opacity = canRepair ? '1' : '0.45';
        btn.addEventListener('click', () => this.callbacks.onRepairSystem(def.key));
        card.querySelector('.upgrade-footer')!.appendChild(btn);
        this.upgradeGrid.appendChild(card);
      }
      return;
    }

    if (this.engTab === 'craft') {
      for (const def of CRAFT_DEFS) {
        const qty = stats.inventory[def.key];
        const canCraft = stats.ore >= def.oreCost && stats.crystals >= def.crystalCost;
        const card = document.createElement('div');
        card.className = 'upgrade-item';
        card.innerHTML = `
          <div>
            <div class="upgrade-name">${def.name} <span style="color:var(--amber)">x${qty}</span></div>
            <div class="upgrade-desc">${def.desc}</div>
          </div>
          <div class="upgrade-footer">
            <span style="font-size:11.5px;color:var(--text-dim)">Craft: ${def.oreCost} Ore${def.crystalCost > 0 ? `, ${def.crystalCost} Mem` : ''}</span>
            <div style="display:flex; gap:6px;"></div>
          </div>
        `;
        const btnRow = card.querySelector('.upgrade-footer div')!;
        const craftBtn = document.createElement('button');
        craftBtn.className = 'hud-btn';
        craftBtn.textContent = 'CRAFT';
        craftBtn.disabled = !canCraft;
        craftBtn.style.opacity = canCraft ? '1' : '0.45';
        craftBtn.addEventListener('click', () => this.callbacks.onCraftItem(def.key));

        const useBtn = document.createElement('button');
        useBtn.className = 'hud-btn active';
        useBtn.textContent = 'USE';
        useBtn.disabled = qty <= 0;
        useBtn.style.opacity = qty > 0 ? '1' : '0.4';
        useBtn.addEventListener('click', () => this.callbacks.onUseItem(def.key));

        btnRow.append(craftBtn, useBtn);
        this.upgradeGrid.appendChild(card);
      }
      return;
    }

    for (const def of UPGRADE_DEFS) {
      const lvl = stats.upgrades[def.key];
      const maxed = lvl >= def.maxLevel;
      const oreNeed = def.oreCost + lvl * 2;
      const crysNeed = def.crystalCost + Math.floor(lvl / 2);
      const canBuy = !maxed && stats.ore >= oreNeed && stats.crystals >= crysNeed;

      const card = document.createElement('div');
      card.className = 'upgrade-item';
      card.innerHTML = `
        <div>
          <div class="upgrade-name">${def.name} <span style="color:var(--amber)">LV.${lvl}/${def.maxLevel}</span></div>
          <div class="upgrade-desc">${def.desc}</div>
        </div>
        <div class="upgrade-footer">
          <span style="font-size:12px;color:var(--text-dim)">${maxed ? 'MAXED OUT' : `Cost: ${oreNeed} Ore${crysNeed > 0 ? `, ${crysNeed} Mem` : ''}`}</span>
        </div>
      `;
      const btn = document.createElement('button');
      btn.className = 'hud-btn';
      btn.textContent = maxed ? 'INSTALLED' : 'UPGRADE';
      btn.disabled = !canBuy;
      btn.style.opacity = canBuy ? '1' : '0.45';
      btn.addEventListener('click', () => this.callbacks.onBuyUpgrade(def.key));
      card.querySelector('.upgrade-footer')!.appendChild(btn);
      this.upgradeGrid.appendChild(card);
    }
  }

  private renderLogsArchive(missions: MissionProgress): void {
    this.logsSummary.textContent = `MEMORIES & PHOTOGRAPHS: ${missions.logsDiscovered.length}/${AUDIO_LOGS.length}  ·  PUZZLES SOLVED: ${missions.puzzlesSolved.length}/4  ·  VOICE TRUTH: ${missions.truthUncovered ? 'UNCOVERED' : 'UNKNOWN'}`;
    this.logsList.innerHTML = '';
    for (const log of AUDIO_LOGS) {
      const found = missions.logsDiscovered.includes(log.id);
      const div = document.createElement('div');
      div.className = `log-card${found ? '' : ' locked'}`;
      if (found) {
        const photoHtml = log.isPhoto && log.photoPalette
          ? `<div class="photo-plate" style="background:linear-gradient(135deg, ${log.photoPalette[0]}, ${log.photoPalette[1]} 55%, ${log.photoPalette[2]});">${log.photoCaption ?? ''}</div>`
          : '';
        div.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div class="upgrade-name">${log.title}</div>
          </div>
          <div class="log-meta">${log.speaker} · ${log.timestamp} · ${log.location}</div>
          ${photoHtml}
          <div class="log-body">${log.transcript}</div>
        `;
        if (log.audioKey) {
          const playBtn = document.createElement('button');
          playBtn.className = 'hud-btn';
          playBtn.textContent = 'REPLAY VOICE';
          playBtn.addEventListener('click', () => this.callbacks.onPlayAudioLog(log.audioKey!));
          div.querySelector('div')!.appendChild(playBtn);
        }
      } else {
        div.innerHTML = `
          <div class="upgrade-name">[UNRECOVERED MEMORY] — ${log.location.toUpperCase()}</div>
          <div class="log-meta">EXPLORE THIS LOCATION TO RECOVER RECORDING / PHOTOGRAPH</div>
        `;
      }
      this.logsList.appendChild(div);
    }
  }

  private renderSecurityCams(stats: PlayerStats, anomalyActive: boolean): void {
    const ctx = this.cctvCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.cctvCanvas.width;
    const h = this.cctvCanvas.height;
    const t = this.cctvTime;

    ctx.fillStyle = '#050d0a';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = stats.systems.power ? 'rgba(60, 220, 140, 0.35)' : 'rgba(255, 70, 90, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(110, 45, w - 220, h - 90);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(110, 45);
    ctx.moveTo(w, 0); ctx.lineTo(w - 110, 45);
    ctx.moveTo(0, h); ctx.lineTo(110, h - 45);
    ctx.moveTo(w, h); ctx.lineTo(w - 110, h - 45);
    ctx.stroke();

    if (this.activeCamIdx === 1) {
      ctx.fillStyle = stats.systems.power ? 'rgba(56, 210, 255, 0.28)' : 'rgba(255, 90, 40, 0.34)';
      ctx.fillRect(w * 0.45, 55, w * 0.1, h - 110);
    } else if (this.activeCamIdx === 2) {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 72, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.activeCamIdx === 3) {
      ctx.fillStyle = 'rgba(220, 240, 255, 0.6)';
      for (let i = 0; i < 35; i++) {
        ctx.fillRect(((i * 97) % w), ((i * 53) % (h - 60)), 2, 2);
      }
    }

    // Temporal precognition anomaly: shows an astronaut figure 4 minutes in the future!
    const showGhost = anomalyActive || this.activeCamIdx === 2;
    if (showGhost && (this.activeCamIdx === 1 || this.activeCamIdx === 2 || this.activeCamIdx === 3)) {
      const gx = w * 0.5 + Math.sin(t * 1.8) * 16;
      const gy = h * 0.54;
      ctx.fillStyle = 'rgba(18, 28, 44, 0.88)';
      ctx.beginPath();
      ctx.ellipse(gx, gy - 44, 15, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(gx - 22, gy - 22, 44, 96);
      // Glowing helmet visor reflection (foreshadowing it is another version of YOU!)
      ctx.fillStyle = 'rgba(110, 225, 255, 0.82)';
      ctx.fillRect(gx - 10, gy - 50, 20, 8);

      ctx.fillStyle = 'rgba(255, 178, 64, 0.94)';
      ctx.font = 'bold 13px Audiowide, sans-serif';
      ctx.fillText('TEMPORAL ANOMALY // FOOTAGE +00:04:12 AHEAD OF CLOCK', 108, h - 22);
      this.cctvStatus.textContent = 'ANOMALY: CAMERA FEED SHOWS AN ASTRONAUT STANDING HERE 4 MINUTES BEFORE YOU ARRIVED.';
      this.cctvStatus.style.color = '#ffba52';
    } else {
      this.cctvStatus.textContent = stats.systems.comms
        ? 'SIGNAL CLEAR · ARCHIVE CYCLE ACTIVE · BIOMETRIC SCAN: 1 HUMAN ABOARD'
        : 'SIGNAL DEGRADED · REPAIR COMMS ARRAY IN ENGINEERING TO REDUCE STATIC';
      this.cctvStatus.style.color = 'var(--text-dim)';
    }

    const noiseCount = stats.systems.comms ? 75 : 230;
    ctx.fillStyle = 'rgba(180, 255, 220, 0.14)';
    for (let i = 0; i < noiseCount; i++) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 14, 1.5);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1.5);
    }

    ctx.fillStyle = '#ff384e';
    if (Math.floor(t * 2) % 2 === 0) {
      ctx.beginPath();
      ctx.arc(24, 24, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d8ffe8';
    ctx.font = 'bold 13px ChakraPetch, sans-serif';
    ctx.fillText(`REC  ${CAM_NAMES[this.activeCamIdx]}`, 38, 28);
    ctx.fillText(`CYCLE ?? // +04:${String(Math.floor(t) % 60).padStart(2, '0')}`, w - 175, 28);
  }

  private renderStarMap(spaceWorld: SpaceWorld): void {
    const ctx = this.mapCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.mapCanvas.width;
    const h = this.mapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(56, 208, 255, 0.14)';
    ctx.lineWidth = 1;
    const cx = w / 2;
    const cy = h / 2 + 20;
    for (const r of [42, 86, 130, 174]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const scale = 0.145;
    const toScreen = (v: { x: number; z: number }) => ({
      x: cx + v.x * scale,
      y: cy + (v.z + 640) * scale,
    });

    ctx.font = 'bold 10px ChakraPetch, sans-serif';
    for (const pl of spaceWorld.planets) {
      const p = toScreen(pl.def.position);
      const r = Math.max(7, pl.def.radius * scale * 0.45);
      ctx.fillStyle = pl.def.mapColor + '44';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = pl.def.isStoryLocation ? '#ffd468' : pl.def.mapColor;
      ctx.lineWidth = pl.def.isStoryLocation ? 2.4 : 1.5;
      ctx.stroke();
      ctx.fillStyle = pl.def.isStoryLocation ? '#ffe8a8' : '#d8e8f8';
      ctx.fillText(pl.def.storyTag ? `${pl.def.storyTag}: ${pl.def.id.toUpperCase()}` : pl.def.name.split(' ')[0], p.x - 28, p.y - r - 4);
    }

    const bh = toScreen(spaceWorld.blackHolePos);
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#ff9933';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bh.x, bh.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffbb66';
    ctx.fillText('BLACK HOLE', bh.x - 26, bh.y - 10);

    const wh = toScreen(spaceWorld.wormholePos);
    ctx.strokeStyle = '#a46bff';
    ctx.beginPath();
    ctx.arc(wh.x, wh.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#c49cff';
    ctx.fillText('WORMHOLE', wh.x - 24, wh.y - 10);

    const sp = toScreen(spaceWorld.playerShip.position);
    ctx.fillStyle = '#38d0ff';
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y - 7);
    ctx.lineTo(sp.x - 5, sp.y + 6);
    ctx.lineTo(sp.x + 5, sp.y + 6);
    ctx.closePath();
    ctx.fill();
  }
}
