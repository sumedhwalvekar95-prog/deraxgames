import type { AudioLogEntry, EndingId, PlanetId, PuzzleId, VoiceAudioKey } from '../types';

export const AUDIO_LOGS: AudioLogEntry[] = [
  {
    id: 'log_vessel_cryo',
    title: 'ARCHIVE MEMORY RESTORED: 01',
    speaker: 'THE MYSTERIOUS VOICE // COMMS',
    timestamp: 'CYCLE ?? // 00:00:01',
    location: 'Location 1: The Research Vessel (Bridge)',
    audioKey: 'voice_echo_1',
    clueSummary: 'A familiar human voice guided your cryo-revival and urges you to restore vessel power.',
    transcript:
      '"You\'re awake. Good. The reactor is failing... restore power to the vessel, and listen closely. There is no crew left aboard Vanguard-IX. Check the Research Terminal, then set course for Earth. I have walked these corridors before."',
  },
  {
    id: 'log_vessel_vault',
    title: 'CLASSIFIED // THE ARCHIVE HYPOTHESIS',
    speaker: 'DR. ELENA ROSTOVA // ARCHIVE PROJECT',
    timestamp: 'PRE-COLLAPSE // FILE 09',
    location: 'Location 1: The Research Vessel (Memory Vault)',
    audioKey: 'voice_warning',
    clueSummary: 'Spacetime retains quantum imprints of prior universes; humanity built The Archive to survive collapse.',
    transcript:
      '"Our interferometers confirmed the impossible: the cosmic microwave background is not random noise—it is a scar. The universe has existed before. We cannot stop the coming contraction, so we are constructing The Archive beyond normal space to carry humanity\'s memory through the next Big Bang."',
  },
  {
    id: 'log_earth_ruins',
    title: 'PHOTOGRAPH & RECORDING // THE SILENT AVENUE',
    speaker: 'THE MYSTERIOUS VOICE // EARTH UPLINK',
    timestamp: 'EARTH SURFACE // ECHO 02',
    location: 'Location 2: Earth — The Silent World',
    audioKey: 'voice_echo_2',
    clueSummary: 'Empty cities, overgrown towers, and a voice that remembers walking these streets before the sky folded.',
    isPhoto: true,
    photoPalette: ['#243b4a', '#5f8b76', '#d8b46a'],
    photoCaption: 'PHOTOGRAPH #01 — Overgrown avenue beneath silent skyscrapers. A single visor reflection is visible in the glass.',
    transcript:
      '"Earth is quiet now. Every street, every photograph, every half-finished coffee cup... we left them behind when the sky folded inward. No war, no fire—only an ocean of silence. Align the research relay here, and the coordinates to the Forgotten Station will open."',
  },
  {
    id: 'log_station_lab',
    title: 'ORBITAL LOG // TIME ANOMALY EXPERIMENT',
    speaker: 'AETHER-IX RESEARCH STATION AI',
    timestamp: 'CYCLE ?? // LAB 04',
    location: 'Location 3: The Forgotten Station',
    audioKey: 'voice_distress',
    clueSummary: 'Station instruments recorded security footage of an astronaut arriving 4 minutes BEFORE docking.',
    isPhoto: true,
    photoPalette: ['#18263a', '#3b7ea1', '#ff9a42'],
    photoCaption: 'PHOTOGRAPH #02 — Security still from Airlock B showing a lone astronaut whose timestamp reads 4 minutes into the future.',
    transcript:
      '"ANOMALY REPORT: Zero living crew aboard Aether-IX. Yet Lab 04\'s quantum clock runs backward whenever the 38 Hz Archive carrier wave intensifies. Security cameras captured a lone astronaut unlocking this console before any vessel entered orbit. The Archive is not merely storing memories—it is replaying them."',
  },
  {
    id: 'log_memory_world',
    title: 'HOLOGRAPHIC ECHO // IMPOSSIBLE HORIZON',
    speaker: 'THE MYSTERIOUS VOICE // REVELATION',
    timestamp: 'PREVIOUS UNIVERSE // FINAL HOUR',
    location: 'Location 4: The Memory World',
    audioKey: 'voice_echo_3',
    clueSummary: 'The Mysterious Voice is a previous version of YOU from an earlier universe.',
    isPhoto: true,
    photoPalette: ['#2d1b4e', '#a464d8', '#ffd27a'],
    photoCaption: 'PHOTOGRAPH #03 — Impossible skyline where ancient stone arches merge with orbital rings beneath a violet-gold sky.',
    transcript:
      '"You recognize my voice now, don\'t you? Every hesitation, every breath inside that helmet... In the previous cycle, I was the astronaut who woke in Cryo-Pod 01. I reached the Archive too late to break the loop, so I left my consciousness in the signal to guide you. Come to The Archive—and decide what survives."',
  },
  {
    id: 'log_archive_core',
    title: 'THE LAST MEMORY // CHAMBER OF REBIRTH',
    speaker: 'ANCIENT ARCHITECTS // THE ARCHIVE',
    timestamp: 'EPOCH ZERO // CORE TESTIMONY',
    location: 'Location 5: The Archive',
    audioKey: 'voice_bb_stage5',
    clueSummary: 'The Archive holds the complete memory of humanity across cycles—awaiting a single human choice.',
    isPhoto: true,
    photoPalette: ['#141024', '#c9933b', '#7be0ff'],
    photoCaption: 'PHOTOGRAPH #04 — Concentric golden rings of The Archive suspended beyond normal spacetime.',
    transcript:
      '"We couldn\'t save the universe. We could only save what it remembers. Whoever stands before this core carries the last intact human mind. Preserve the Archive to keep our memories eternal through endless rebirths, break the cycle to set the cosmos free—or weave your own living truth into a new dawn."',
  },
  {
    id: 'log_kepler_wreck',
    title: 'DRIFTING BEACON // KEPLER-9B CANYON',
    speaker: 'NAVIGATOR N. HENDRICKS',
    timestamp: 'LAST EXPEDITION // RING SECTOR',
    location: 'Kepler-9b (Ringed World)',
    audioKey: 'voice_log_vance',
    clueSummary: 'Scout ships tracing the golden Archive signal found echoes of Earth cities buried in alien stone.',
    transcript:
      '"The rings of Kepler-9b aren\'t just ice—our spectrometer found microscopic silica etched with human music and star charts. The universe really does remember everything that ever lived."',
  },
  {
    id: 'log_mars_bunker',
    title: 'ARES IV // SILENT OBSERVATORY',
    speaker: 'CHIEF ENG. MARCUS CHEN',
    timestamp: 'FINAL CYCLE // DOME 02',
    location: 'Ares IV (Mars)',
    audioKey: 'voice_warning',
    clueSummary: 'Mars telescopes watched the Archive activate just before the previous cosmos collapsed.',
    transcript:
      '"From Ares IV we watched the distant horizon ignite with golden rings. Then every radio channel began whispering in our own voices—repeating words we hadn\'t spoken yet."',
  },
  {
    id: 'log_cryos_spire',
    title: 'CRYOS-7 // SUB-GLACIAL RESONANCE',
    speaker: 'DR. SORA TAKAHASHI',
    timestamp: 'PRE-COLLAPSE // GLACIER LAB',
    location: 'Cryos-7 (Ice World)',
    audioKey: 'voice_entity',
    clueSummary: 'A resonant spire beneath the ice predates the current Big Bang by billions of years.',
    transcript:
      '"Radiometric dating failed—the obsidian spire under Cryos-7 is older than our stars. It hums at the exact frequency of a human resting heartbeat."',
  },
];

export const PLANET_LOG_MAP: Record<PlanetId, string> = {
  earth: 'log_earth_ruins',
  station: 'log_station_lab',
  memory: 'log_memory_world',
  archive: 'log_archive_core',
  ringed: 'log_kepler_wreck',
  mars: 'log_mars_bunker',
  ice: 'log_cryos_spire',
  lava: 'log_vessel_vault',
};

export interface PuzzleDef {
  id: PuzzleId;
  title: string;
  subtitle: string;
  location: string;
  targets: [number, number, number];
  rewardText: string;
}

export const PUZZLE_DEFS: Record<PuzzleId, PuzzleDef> = {
  vessel_power: {
    id: 'vessel_power',
    title: 'REACTOR HARMONIC STABILIZATION',
    subtitle: 'Align the three plasma resonance oscillators to restore Vanguard-IX main power and unseal the Memory Vault.',
    location: 'The Research Vessel',
    targets: [35, 68, 52],
    rewardText: 'Main Reactor stabilized! Emergency lighting cleared and the Memory Vault is now unsealed.',
  },
  earth_relay: {
    id: 'earth_relay',
    title: 'EARTH RESEARCH FACILITY UPLINK',
    subtitle: 'Tune the abandoned atmospheric dish to lock onto the Forgotten Station\'s hidden orbital frequency.',
    location: 'Earth — The Silent World',
    targets: [74, 28, 61],
    rewardText: 'Orbital uplink restored! Encrypted telemetry from The Forgotten Station decrypted.',
  },
  station_lab: {
    id: 'station_lab',
    title: 'AETHER-IX SEALED LAB OVERRIDE',
    subtitle: 'Synchronize the 38 Hz quantum phase locks to unseal the Forgotten Station\'s Archive Research Chamber.',
    location: 'The Forgotten Station',
    targets: [42, 81, 26],
    rewardText: 'Lab 04 unsealed! Coordinates to The Memory World locked into navigation.',
  },
  memory_resonance: {
    id: 'memory_resonance',
    title: 'IDENTITY ECHO SYNCHRONIZATION',
    subtitle: 'Harmonize your suit telemetry with the impossible memory wave to uncover who is speaking to you.',
    location: 'The Memory World',
    targets: [58, 44, 79],
    rewardText: 'IDENTITY TRUTH UNCOVERED: The Mysterious Voice is your own previous self from the last cycle of the universe!',
  },
};

export interface RadioTransmission {
  speaker: string;
  text: string;
  audioKey?: VoiceAudioKey;
  minLogs?: number;
}

export const MYSTERIOUS_VOICE_TRANSMISSIONS: RadioTransmission[] = [
  {
    speaker: 'MYSTERIOUS VOICE // CH-01',
    text: '"...steady your breathing. You\'ve been asleep since the dawn of this cycle. Restore the reactor, and check the cameras—time doesn\'t sit still on this hull."',
    audioKey: 'voice_echo_1',
    minLogs: 0,
  },
  {
    speaker: 'MYSTERIOUS VOICE // DISTANT SIGNAL',
    text: '"...don\'t be alarmed if a corridor looks different when you turn back. Memory leaks through the bulkheads when the Archive pulses."',
    audioKey: 'voice_distress',
    minLogs: 1,
  },
  {
    speaker: 'MYSTERIOUS VOICE // EARTH FREQUENCY',
    text: '"...you\'re about to step onto silent streets you already know by heart. Look for the glowing relay in the ruins."',
    audioKey: 'voice_echo_2',
    minLogs: 2,
  },
  {
    speaker: 'MYSTERIOUS VOICE // ECHO-01',
    text: '"...I hid the truth at first because I wasn\'t sure you could bear it. I am what remains of you from the universe before this one. Meet me at The Archive."',
    audioKey: 'voice_echo_3',
    minLogs: 4,
  },
];

export interface EndingDefinition {
  id: EndingId;
  code: string;
  title: string;
  tagline: string;
  description: string;
  epilogue: string;
  accentColor: string;
  requiresTruth?: boolean;
}

export const ENDINGS: Record<EndingId, EndingDefinition> = {
  preserve: {
    id: 'preserve',
    code: 'ENDING A',
    title: 'PRESERVE THE ARCHIVE',
    tagline: 'Allow the cosmic cycle to continue, safeguarding every human memory forever.',
    description:
      'Stabilize the Archive\'s golden containment rings. Humanity\'s art, voices, and history will survive the next collapse—and another astronaut will wake again when the universe begins anew.',
    epilogue:
      'You place your gloved hand against the warm obsidian core. Across the chamber, billions of golden sparks rise like lanterns into the void—every song, every photograph, every quiet street on Earth preserved against the coming dark. As the stars draw inward, a gentle voice whispers in your helmet: "Thank you. We will not be forgotten." Far in the next dawn, a cryogenic chamber hums to life.',
    accentColor: '#38d0ff',
  },
  break: {
    id: 'break',
    code: 'ENDING B',
    title: 'BREAK THE CYCLE',
    tagline: 'Dismantle the Archive and free the universe from eternal repetition.',
    description:
      'Release the harmonic locks and let the Archive dissolve into starlight. The memories of vanished civilizations will fade forever, but the next universe will be truly free and unwritten.',
    epilogue:
      'One by one, the colossal rings slow and drift apart, shattering into silent rivers of light. The echoing voices fade—not in fear, but in release. For the first time in eternity, the cosmos exhales without a script. The future ahead is completely unknown, fragile, and real. You turn toward the open starfield, no longer a ghost of yesterday, and take your first truly new step.',
    accentColor: '#ff7848',
  },
  final_memory: {
    id: 'final_memory',
    code: 'ENDING C // HIDDEN TRUTH',
    title: 'THE FINAL MEMORY',
    tagline: 'Merge with Echo-01 and rewrite the seed of cosmic rebirth.',
    description:
      'Having uncovered that the Mysterious Voice is your own previous self, weave your living consciousness into the Archive—transforming it from a tomb of echoes into a living bridge for humanity\'s return.',
    epilogue:
      'Your visor reflection aligns with the golden hologram of Echo-01—two versions of the same soul meeting across the death of a universe. Instead of repeating the past or erasing it, you fold your living memories into the Archive\'s heart. A resonant chord sweeps beyond normal space. On a quiet blue world far away, lights flicker back on along an empty avenue, and the sky clears to a breathtaking dawn. The universe remembers—and this time, humanity wakes up with it.',
    accentColor: '#ffd25a',
    requiresTruth: true,
  },
};

export function getAudioLogById(id: string): AudioLogEntry | undefined {
  return AUDIO_LOGS.find((l) => l.id === id);
}
