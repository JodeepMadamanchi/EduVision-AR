import { buildGraphPartCatalog } from './graphTraversal';

export type HardwareModelId =
  | 'ddr4'
  | 'esp32'
  | 'rpi4'
  | 'arduino'
  | 'ic_engine'
  | 'si_engine'
  | 'heart'
  | 'brain'
  | 'bfs'
  | 'dfs'
  | 'neural_net'
  | 'transformer'
  | 'llm'
  | 'milling'
  | 'drilling'
  | 'lathe'
  | 'taper_turning';

export interface PartMetadata {
  id: string;
  name: string;
  role: string;
}

export interface CameraPreset {
  position: [number, number, number];
  target: [number, number, number];
}

export interface HardwareModelSpec {
  id: HardwareModelId;
  label: string;
  camera: CameraPreset;
  parts: Record<string, PartMetadata>;
}

export const HARDWARE_MODELS: readonly HardwareModelSpec[] = [
  {
    id: 'ddr4',
    label: 'DDR4 RAM',
    camera: {
      position: [4.4, 2.7, 6.4],
      target: [0, 0.25, 0],
    },
    parts: {
      ddr4_pcb: {
        id: 'ddr4_pcb',
        name: '8-Layer DIMM PCB & Alignment Notch',
        role: 'Multi-layer fiberglass substrate routing high-speed differential clock and data traces with an off-center DDR4 keying notch.',
      },
      ddr4_edge_connector: {
        id: 'ddr4_edge_connector',
        name: '288-Pin Gold Edge Connector',
        role: 'Hard-gold plated contact fingers delivering power rails, address lines, and 64-bit memory bus signals to the motherboard slot.',
      },
      ddr4_dram_ics: {
        id: 'ddr4_dram_ics',
        name: '8× DDR4 SDRAM Memory ICs',
        role: 'High-density FBGA synchronous dynamic RAM packages storing active system instructions and volatile data.',
      },
      ddr4_spd_caps: {
        id: 'ddr4_spd_caps',
        name: 'SPD EEPROM & Decoupling Array',
        role: 'Stores XMP/JEDEC timing profiles for BIOS initialization while ceramic capacitors stabilize voltage transients.',
      },
      ddr4_heatsink_front: {
        id: 'ddr4_heatsink_front',
        name: 'Front Brushed Aluminum Heat Spreader',
        role: 'Anodized aluminum thermal shield dissipating heat away from the front DRAM dies via thermal interface tape.',
      },
      ddr4_heatsink_back: {
        id: 'ddr4_heatsink_back',
        name: 'Rear Brushed Aluminum Heat Spreader',
        role: 'Rear thermal plate balancing mechanical rigidity and radiating heat from the back side of the memory PCB.',
      },
    },
  },
  {
    id: 'esp32',
    label: 'ESP32 DevKit V1',
    camera: {
      position: [-0.22, 2.55, 4.15],
      target: [0.0, -0.05, 0.0],
    },
    parts: {
      esp32_pcb: {
        id: 'esp32_pcb',
        name: 'ESP32 DevKit V1 PCB (30-Pin)',
        role: 'Double-sided FR-4 development board (51.5mm × 28.0mm) with 30-pin breadboard layout and 4 mounting holes.',
      },
      esp32_wroom32: {
        id: 'esp32_wroom32',
        name: 'ESP-WROOM-32 Wi-Fi + BLE Module',
        role: 'Xtensa dual-core 32-bit LX6 microprocessor (240 MHz, 4MB SPI Flash, 520KB SRAM) with Wi-Fi 802.11 b/g/n and Bluetooth 4.2.',
      },
      esp32_antenna: {
        id: 'esp32_antenna',
        name: '2.4 GHz Meandered PCB Antenna',
        role: 'Quarter-wave inverted-F meandered gold copper trace antenna tuned to the 2.4 GHz ISM band for wireless RF transmission.',
      },
      esp32_ams1117: {
        id: 'esp32_ams1117',
        name: 'AMS1117 3.3V Voltage Regulator',
        role: 'Low-dropout (LDO) linear regulator stepping 5V USB/VIN input down to a clean 3.3V supply (up to 800mA) for the ESP32.',
      },
      esp32_cp2102: {
        id: 'esp32_cp2102',
        name: 'CP2102 USB-to-UART Bridge',
        role: 'Single-chip Silicon Labs USB-to-UART serial bridge with auto-reset transistor logic for seamless firmware flashing.',
      },
      esp32_micro_usb: {
        id: 'esp32_micro_usb',
        name: 'Micro-USB Port (Power & Serial)',
        role: '5-pin Micro-USB Type-B receptacle providing 5V board power and bidirectional UART serial communication.',
      },
      esp32_en_led: {
        id: 'esp32_en_led',
        name: 'EN (Reset) Button & Power LED',
        role: 'Hardware reset push button pulling CHIP_PU (EN) low to reboot the ESP32, paired with the red 3.3V power LED.',
      },
      esp32_boot_btn: {
        id: 'esp32_boot_btn',
        name: 'BOOT (GPIO0) Tactile Switch',
        role: 'Pulls GPIO0 low during reset to place the ESP32 ROM bootloader into UART serial download mode.',
      },
      esp32_gpio_a: {
        id: 'esp32_gpio_a',
        name: 'GPIO Header Row A (15-Pin)',
        role: '15-pin male header exposing 3V3, GND, D15, D2, D4, RX2, TX2, D5, D18, D19, D21, RX0, TX0, D22, and D23.',
      },
      esp32_gpio_b: {
        id: 'esp32_gpio_b',
        name: 'GPIO Header Row B (15-Pin)',
        role: '15-pin male header exposing EN, VP, VN, D34, D35, D32, D33, D25, D26, D27, D14, D12, GND, D13, and VIN.',
      },
    },
  },
  {
    id: 'rpi4',
    label: 'Raspberry Pi 4',
    camera: {
      position: [0.4, 3.3, 4.9],
      target: [0.15, 0.15, 0],
    },
    parts: {
      rpi4_pcb: {
        id: 'rpi4_pcb',
        name: 'Raspberry Pi 4 PCB',
        role: '4-layer printed circuit board (85mm × 56mm) with copper signal routing, ground planes, and 4 mounting holes.',
      },
      rpi4_gpio: {
        id: 'rpi4_gpio',
        name: '40-Pin GPIO Header',
        role: 'Standard 2.54mm pitch 40-pin general-purpose I/O header supporting 3.3V/5V power, I2C, SPI, UART, and PWM.',
      },
      rpi4_soc: {
        id: 'rpi4_soc',
        name: 'Broadcom BCM2711 SoC',
        role: 'Quad-core ARM Cortex-A72 (ARMv8) 64-bit processor @ 1.8GHz with VideoCore VI GPU supporting 4Kp60 H.265 decode.',
      },
      rpi4_sdram: {
        id: 'rpi4_sdram',
        name: 'LPDDR4-3200 SDRAM',
        role: 'High-speed low-power DDR4 system memory chip (available in 1GB, 2GB, 4GB, or 8GB capacities).',
      },
      rpi4_dsi: {
        id: 'rpi4_dsi',
        name: 'MIPI DSI Display Port',
        role: '2-lane MIPI Display Serial Interface ribbon connector for official Raspberry Pi touchscreens and LCD panels.',
      },
      rpi4_csi: {
        id: 'rpi4_csi',
        name: 'MIPI CSI Camera Port',
        role: '2-lane MIPI Camera Serial Interface ribbon connector for Raspberry Pi Camera Modules.',
      },
      rpi4_usbc: {
        id: 'rpi4_usbc',
        name: 'USB-C Power Input',
        role: '5V DC / 3A minimum USB Type-C power delivery receptacle supporting USB OTG data.',
      },
      rpi4_hdmi0: {
        id: 'rpi4_hdmi0',
        name: 'Micro-HDMI 0 (4Kp60)',
        role: 'Primary micro-HDMI output supporting up to 4K resolution at 60Hz.',
      },
      rpi4_hdmi1: {
        id: 'rpi4_hdmi1',
        name: 'Micro-HDMI 1 (Dual Display)',
        role: 'Secondary micro-HDMI output enabling dual-monitor 4K desktop configurations.',
      },
      rpi4_audio: {
        id: 'rpi4_audio',
        name: '3.5mm Stereo Audio & Video Jack',
        role: '4-pole TRRS analog stereo audio and composite video output port.',
      },
      rpi4_ethernet: {
        id: 'rpi4_ethernet',
        name: 'Gigabit Ethernet (RJ45)',
        role: 'True Gigabit Ethernet controller with Power-over-Ethernet (PoE) 4-pin header support.',
      },
      rpi4_usb3: {
        id: 'rpi4_usb3',
        name: 'Dual USB 3.0 Ports',
        role: 'Two high-speed 5 Gbps SuperSpeed USB 3.0 Type-A ports for external SSDs and high-bandwidth peripherals.',
      },
      rpi4_usb2: {
        id: 'rpi4_usb2',
        name: 'Dual USB 2.0 Ports',
        role: 'Two 480 Mbps USB 2.0 Type-A ports ideal for keyboards, mice, and USB HID controllers.',
      },
    },
  },
  {
    id: 'arduino',
    label: 'Arduino Uno R3',
    camera: {
      position: [0.15, 3.25, 4.85],
      target: [0.05, 0.1, 0],
    },
    parts: {
      arduino_pcb: {
        id: 'arduino_pcb',
        name: 'Arduino Uno R3 PCB',
        role: '2-layer FR-4 printed circuit board (68.6mm × 53.4mm) with copper trace routing, vias, and 4 mounting holes.',
      },
      arduino_usb_b: {
        id: 'arduino_usb_b',
        name: 'USB Type-B Port',
        role: 'Full-speed USB 2.0 Type-B receptacle for uploading sketches and 5V serial communication with a host PC.',
      },
      arduino_dc_jack: {
        id: 'arduino_dc_jack',
        name: 'DC Barrel Power Jack (7–12V)',
        role: 'Center-positive 2.1mm DC barrel receptacle accepting 7V–12V external power supply input.',
      },
      arduino_atmega16u2: {
        id: 'arduino_atmega16u2',
        name: 'ATmega16U2 USB Interface IC',
        role: '8-bit AVR microcontroller programmed as a USB-to-TTL serial converter bridging USB data to the ATmega328P.',
      },
      arduino_crystal: {
        id: 'arduino_crystal',
        name: '16 MHz Quartz Crystal Oscillator',
        role: 'Precision 16.000 MHz quartz resonator providing the external system clock signal for the ATmega328P.',
      },
      arduino_atmega328p: {
        id: 'arduino_atmega328p',
        name: 'ATmega328P-PU Microcontroller',
        role: '8-bit AVR RISC microcontroller (32KB Flash, 2KB SRAM, 1KB EEPROM, 16MHz) mounted in a 28-pin DIP socket.',
      },
      arduino_digital_headers: {
        id: 'arduino_digital_headers',
        name: 'Digital I/O Headers (D0–D13)',
        role: '14 digital input/output pins (6 PWM~ outputs on D3, D5, D6, D9, D10, D11), UART TX/RX, GND, and AREF.',
      },
      arduino_power_header: {
        id: 'arduino_power_header',
        name: 'Power Header (3.3V / 5V / GND / VIN)',
        role: '8-pin power rail header providing regulated 3.3V, 5V, GND, VIN, IOREF, and RESET lines.',
      },
      arduino_analog_header: {
        id: 'arduino_analog_header',
        name: 'Analog Input Header (A0–A5)',
        role: '6-channel 10-bit Analog-to-Digital Converter (ADC) inputs (0–5V) with shared I2C SDA/SCL on A4/A5.',
      },
      arduino_icsp: {
        id: 'arduino_icsp',
        name: 'ICSP Programming Header (6-Pin)',
        role: 'In-Circuit Serial Programming (SPI: MISO, MOSI, SCK, RESET, 5V, GND) for flashing bootloaders directly.',
      },
      arduino_power_caps_leds: {
        id: 'arduino_power_caps_leds',
        name: 'Power Capacitors & Status LEDs',
        role: 'Dual 47µF aluminum electrolytic decoupling capacitors for voltage stabilization plus TX/RX and ON status LEDs.',
      },
    },
  },
  {
    id: 'ic_engine',
    label: 'IC Engine',
    camera: {
      position: [6.4, 3.6, 8.6],
      target: [0, 1.85, 0],
    },
    parts: {
      ic_block: {
        id: 'ic_block',
        name: 'Translucent Cylinder Block & Crankcase',
        role: 'Cast housing enclosing the cylinder sleeve and crankcase while revealing internal reciprocating motion.',
      },
      ic_head_injector: {
        id: 'ic_head_injector',
        name: 'Cylinder Head & Direct Fuel Injector',
        role: 'Seals the combustion chamber and atomizes high-pressure diesel directly into superheated compressed air without a spark plug.',
      },
      ic_valves: {
        id: 'ic_valves',
        name: 'Intake & Exhaust Valves with Springs',
        role: 'Poppet valves and helical return springs regulating fresh air intake and high-temperature exhaust gas scavenging.',
      },
      ic_piston: {
        id: 'ic_piston',
        name: 'Piston & Compression Rings',
        role: 'Compresses intake air at high compression ratios (16:1–22:1) to trigger auto-ignition and captures combustion pressure.',
      },
      ic_conrod: {
        id: 'ic_conrod',
        name: 'Forged Steel Connecting Rod',
        role: 'Transfers high axial combustion thrust from the piston wrist pin down to the rotating crankshaft journal.',
      },
      ic_crankshaft: {
        id: 'ic_crankshaft',
        name: 'Crankshaft & Counterweights',
        role: 'Converts reciprocating piston force into smooth rotary torque while counterweights balance inertial vibration.',
      },
      ic_flywheel: {
        id: 'ic_flywheel',
        name: 'Cast-Iron Flywheel',
        role: 'Stores rotational kinetic energy to carry the piston smoothly through non-power compression and exhaust strokes.',
      },
    },
  },
  {
    id: 'si_engine',
    label: 'SI Engine',
    camera: {
      position: [6.4, 3.6, 8.6],
      target: [0, 1.85, 0],
    },
    parts: {
      si_block: {
        id: 'si_block',
        name: 'Translucent Cylinder Block & Crankcase',
        role: 'Structural engine block and lower crankcase framing the combustion bore and supporting crankshaft main bearings.',
      },
      si_spark_plug: {
        id: 'si_spark_plug',
        name: 'Central Spark Plug',
        role: 'Delivers a high-voltage electric arc across its gap at top dead center to ignite the compressed air-fuel mixture.',
      },
      si_head: {
        id: 'si_head',
        name: 'Cylinder Head & Ports',
        role: 'Forms the combustion dome, houses intake/exhaust gas passages, and supports overhead valve train components.',
      },
      si_cam_valves: {
        id: 'si_cam_valves',
        name: 'Camshaft Lobes & Intake/Exhaust Valves',
        role: 'Eccentric cam lobes synchronize valve opening and closing precisely with the 4-stroke Otto cycle.',
      },
      si_piston_pin: {
        id: 'si_piston_pin',
        name: 'Piston & Wrist Pin',
        role: 'Draws in and compresses the air-fuel charge, pivoting on the hardened steel wrist pin during combustion.',
      },
      si_conrod: {
        id: 'si_conrod',
        name: 'Connecting Rod',
        role: 'Articulated beam linking the reciprocating piston wrist pin to the offset crankpin journal.',
      },
      si_crankshaft: {
        id: 'si_crankshaft',
        name: 'Crankshaft',
        role: 'Transforms linear downward power strokes into continuous rotational output torque for the drivetrain.',
      },
    },
  },
  {
    id: 'heart',
    label: 'Human Heart',
    camera: {
      position: [0.2, 0.35, 7.6],
      target: [0, 0.15, 0],
    },
    parts: {
      heart_vena_cava: {
        id: 'heart_vena_cava',
        name: 'Superior & Inferior Vena Cava',
        role: 'Great veins returning deoxygenated blood from upper and lower systemic circulation directly into the right atrium.',
      },
      heart_right_atrium: {
        id: 'heart_right_atrium',
        name: 'Right Atrium',
        role: 'Thin-walled upper right receiving chamber holding deoxygenated blood before ventricular filling through the tricuspid valve.',
      },
      heart_tricuspid: {
        id: 'heart_tricuspid',
        name: 'Tricuspid Valve (Right AV Valve)',
        role: 'Three-cusp atrioventricular valve preventing backflow of deoxygenated blood from the right ventricle into the right atrium.',
      },
      heart_right_ventricle: {
        id: 'heart_right_ventricle',
        name: 'Right Ventricle',
        role: 'Thinner-walled pumping chamber propelling deoxygenated blood into the pulmonary trunk toward the lungs (pulmonary circulation).',
      },
      heart_pulmonary_valve: {
        id: 'heart_pulmonary_valve',
        name: 'Pulmonary Semilunar Valve',
        role: 'Three-pocket semilunar valve guarding the right ventricular exit into the pulmonary trunk, closing during diastole (dub sound).',
      },
      heart_pulmonary: {
        id: 'heart_pulmonary',
        name: 'Pulmonary Trunk & Arteries',
        role: 'Only arteries in postnatal circulation carrying deoxygenated blood, dividing to supply left and right lungs for oxygenation.',
      },
      heart_pulmonary_veins: {
        id: 'heart_pulmonary_veins',
        name: 'Four Pulmonary Veins',
        role: 'Only veins carrying freshly oxygenated blood from the lungs back into the left atrium.',
      },
      heart_left_atrium: {
        id: 'heart_left_atrium',
        name: 'Left Atrium',
        role: 'Upper left chamber receiving oxygenated blood from pulmonary veins and delivering it through the mitral valve.',
      },
      heart_bicuspid: {
        id: 'heart_bicuspid',
        name: 'Bicuspid (Mitral) Valve',
        role: 'Two-flap left atrioventricular valve ensuring unidirectional oxygenated blood flow from left atrium to left ventricle.',
      },
      heart_left_ventricle: {
        id: 'heart_left_ventricle',
        name: 'Left Ventricle (Thick Myocardium)',
        role: 'Thickest-walled cardiac chamber (~3× right ventricle) generating high systemic pressure to eject oxygenated blood into the aorta.',
      },
      heart_aortic_valve: {
        id: 'heart_aortic_valve',
        name: 'Aortic Semilunar Valve',
        role: 'Three-cusp valve at the left ventricular outflow tract opening under systolic pressure and preventing aortic regurgitation.',
      },
      heart_aorta: {
        id: 'heart_aorta',
        name: 'Aortic Arch',
        role: 'Largest elastic systemic artery distributing high-pressure oxygenated blood to the coronary, cranial, and systemic vessels.',
      },
      heart_septum: {
        id: 'heart_septum',
        name: 'Interatrial & Interventricular Septum',
        role: 'Muscular and membranous partition completely separating oxygenated left-heart blood from deoxygenated right-heart blood.',
      },
      heart_conduction: {
        id: 'heart_conduction',
        name: 'SA Node & AV Node Conduction Markers',
        role: 'Sinoatrial (SA) natural pacemaker initiates ~72 bpm impulses; Atrioventricular (AV) node delays conduction for full atrial emptying.',
      },
    },
  },
  {
    id: 'brain',
    label: 'Human Brain',
    camera: {
      position: [4.2, 2.8, 6.6],
      target: [0, 1.75, 0],
    },
    parts: {
      brain_frontal_l: {
        id: 'brain_frontal_l',
        name: 'Left Frontal Lobe',
        role: 'Forebrain cerebrum governing voluntary motor cortex, Broca’s speech production area, reasoning, and executive planning.',
      },
      brain_frontal_r: {
        id: 'brain_frontal_r',
        name: 'Right Frontal Lobe',
        role: 'Forebrain cerebrum coordinating attention, impulse control, planning, and contralateral left-side motor execution.',
      },
      brain_parietal_l: {
        id: 'brain_parietal_l',
        name: 'Left Parietal Lobe',
        role: 'Forebrain somatosensory cortex integrating touch, temperature, pain, and symbolic spatial/mathematical cognition.',
      },
      brain_parietal_r: {
        id: 'brain_parietal_r',
        name: 'Right Parietal Lobe',
        role: 'Forebrain somatosensory center processing contralateral tactile sensation, proprioception, and 3D spatial orientation.',
      },
      brain_temporal_l: {
        id: 'brain_temporal_l',
        name: 'Left Temporal Lobe',
        role: 'Forebrain lobe housing the auditory cortex, Wernicke’s language comprehension area, and verbal memory.',
      },
      brain_temporal_r: {
        id: 'brain_temporal_r',
        name: 'Right Temporal Lobe',
        role: 'Forebrain lobe interpreting acoustic pitch, facial recognition, and auditory-spatial memory traces.',
      },
      brain_occipital: {
        id: 'brain_occipital',
        name: 'Occipital Lobe',
        role: 'Posterior forebrain visual cortex decoding optic nerve inputs for color, motion, and spatial form.',
      },
      brain_corpus_callosum: {
        id: 'brain_corpus_callosum',
        name: 'Corpus Callosum',
        role: 'Thick C-shaped myelinated nerve fiber tract of the forebrain connecting left and right cerebral hemispheres.',
      },
      brain_thalamus: {
        id: 'brain_thalamus',
        name: 'Thalamus',
        role: 'Major diencephalon (forebrain) relay station coordinating sensory and motor signaling toward the cerebral cortex.',
      },
      brain_hypothalamus: {
        id: 'brain_hypothalamus',
        name: 'Hypothalamus & Pituitary Stalk',
        role: 'Forebrain homeostasis hub regulating body temperature, hunger/thirst, circadian rhythm, and pituitary neuroendocrine secretion.',
      },
      brain_limbic: {
        id: 'brain_limbic',
        name: 'Limbic System (Hippocampus & Amygdala)',
        role: 'Inner forebrain circuit (with hypothalamus) regulating memory consolidation, emotional drive, rage, fear, and sexual behavior.',
      },
      brain_midbrain: {
        id: 'brain_midbrain',
        name: 'Midbrain (Corpora Quadrigemina)',
        role: 'Brainstem relay between forebrain and hindbrain containing four colliculi (corpora quadrigemina) for visual/auditory reflexes.',
      },
      brain_pons: {
        id: 'brain_pons',
        name: 'Pons Varolii',
        role: 'Hindbrain fiber bridge interconnecting brain regions and housing the pneumotaxic center moderating respiratory rhythm.',
      },
      brain_medulla: {
        id: 'brain_medulla',
        name: 'Medulla Oblongata',
        role: 'Vital hindbrain center controlling involuntary respiration, cardiovascular rate, blood pressure, and gastric/swallowing reflexes.',
      },
      brain_cerebellum: {
        id: 'brain_cerebellum',
        name: 'Cerebellum',
        role: 'Convoluted hindbrain structure coordinating posture, equilibrium, muscle tone, and precision of voluntary movements.',
      },
    },
  },
  {
    id: 'bfs',
    label: 'BFS',
    camera: {
      position: [0, 0, 15.8],
      target: [0, 0, 0],
    },
    parts: buildGraphPartCatalog('bfs'),
  },
  {
    id: 'dfs',
    label: 'DFS',
    camera: {
      position: [0, 0, 15.8],
      target: [0, 0, 0],
    },
    parts: buildGraphPartCatalog('dfs'),
  },
  {
    id: 'neural_net',
    label: 'Neural Networks',
    camera: {
      position: [4.2, 2.7, 6.8],
      target: [0, 1.0, 0],
    },
    parts: {
      nn_input: {
        id: 'nn_input',
        name: 'Input Layer Nodes',
        role: 'Ingests raw normalized feature vectors (x₁…x₄) and forwards them into the first weighted synapse matrix.',
      },
      nn_hidden1: {
        id: 'nn_hidden1',
        name: 'Hidden Layer 1 (ReLU)',
        role: 'Computes affine weighted sums plus bias and applies non-linear ReLU activations to extract low-level patterns.',
      },
      nn_hidden2: {
        id: 'nn_hidden2',
        name: 'Hidden Layer 2 (Feature Composition)',
        role: 'Combines earlier hidden activations into higher-order abstract representations before final classification.',
      },
      nn_output: {
        id: 'nn_output',
        name: 'Output Layer Nodes',
        role: 'Produces final class logits or continuous regression predictions from the learned deep representations.',
      },
      nn_synapses_1: {
        id: 'nn_synapses_1',
        name: 'Input → Hidden 1 Synapse Weights',
        role: 'Learned excitatory and inhibitory weight connections scaling each input feature into Hidden Layer 1.',
      },
      nn_synapses_2: {
        id: 'nn_synapses_2',
        name: 'Hidden 1 → Hidden 2 Synapse Weights',
        role: 'Dense intermediate weight matrix routing composed feature activations between hidden layers.',
      },
      nn_synapses_3: {
        id: 'nn_synapses_3',
        name: 'Hidden 2 → Output Synapse Weights',
        role: 'Final projection weights mapping internal latent features onto the output prediction nodes.',
      },
    },
  },
  {
    id: 'transformer',
    label: 'Transformers',
    camera: {
      position: [5.4, 3.2, 7.6],
      target: [0, 1.6, 0],
    },
    parts: {
      tf_embeddings: {
        id: 'tf_embeddings',
        name: 'Token Embeddings + Positional Encoding',
        role: 'Maps discrete token IDs into dense vectors and injects sinusoidal/rotary sequence order information.',
      },
      tf_qkv: {
        id: 'tf_qkv',
        name: 'Query (Q) / Key (K) / Value (V) Projections',
        role: 'Three parallel linear projections transforming each token embedding into search queries, index keys, and payload values.',
      },
      tf_attention: {
        id: 'tf_attention',
        name: 'Multi-Head Self-Attention Matrix',
        role: 'Computes scaled dot-product Q·Kᵀ similarity scores and aggregates context-weighted Value vectors across heads.',
      },
      tf_add_norm: {
        id: 'tf_add_norm',
        name: 'Add & Norm (Residual Skip Path)',
        role: 'Adds the unperturbed residual skip signal and applies LayerNorm to stabilize gradients across deep blocks.',
      },
      tf_ffn: {
        id: 'tf_ffn',
        name: 'Feed-Forward Network (FFN)',
        role: 'Position-wise two-layer MLP expanding and projecting each token representation independently after attention.',
      },
    },
  },
  {
    id: 'llm',
    label: 'LLM',
    camera: {
      position: [4.8, 3.3, 8.6],
      target: [0.1, 1.05, 0],
    },
    parts: {
      llm_tokenizer: {
        id: 'llm_tokenizer',
        name: 'Tokenizer & Vocabulary Embeddings',
        role: 'Splits prompt text into subword BPE tokens and looks up high-dimensional initial vector embeddings.',
      },
      llm_decoder_stack: {
        id: 'llm_decoder_stack',
        name: 'Stacked Transformer Decoder Blocks',
        role: 'Applies sequential masked causal self-attention and FFN layers to refine contextual token representations.',
      },
      llm_lm_head: {
        id: 'llm_lm_head',
        name: 'Final LayerNorm & LM Head Projection',
        role: 'Normalizes the top decoder hidden state and projects it onto raw logits across the entire token vocabulary.',
      },
      llm_softmax: {
        id: 'llm_softmax',
        name: 'Softmax Probability & Token Sampling',
        role: 'Converts logits into normalized next-token probabilities and samples the next output token autoregressively.',
      },
    },
  },
  {
    id: 'milling',
    label: 'Milling Machine',
    camera: {
      position: [5.8, 3.6, 7.6],
      target: [0, 1.65, 0],
    },
    parts: {
      mill_base_column: {
        id: 'mill_base_column',
        name: 'Heavy Cast-Iron Base & Column',
        role: 'Rigid vibration-damping structural backbone housing the main drive motor and supporting vertical dovetail guideways.',
      },
      mill_knee: {
        id: 'mill_knee',
        name: 'Knee & Vertical Elevating Screw',
        role: 'Slides vertically along column ways via the elevating screw to position Z-axis depth of cut and table height.',
      },
      mill_saddle: {
        id: 'mill_saddle',
        name: 'Cross-Slide Saddle (Y-Axis Feed)',
        role: 'Intermediate carriage mounted on the knee providing precision perpendicular Y-axis cross-feed positioning.',
      },
      mill_table_vise: {
        id: 'mill_table_vise',
        name: 'T-Slot Worktable, Vise & Workpiece',
        role: 'Precision ground table feeding longitudinally along the X-axis to pass the clamped metal billet beneath the rotating cutter.',
      },
      mill_head: {
        id: 'mill_head',
        name: 'Overarm Ram & Vertical Spindle Head',
        role: 'Cantilevered upper housing holding the vertical spindle quill, collet chuck, and speed-reduction drive.',
      },
      mill_cutter: {
        id: 'mill_cutter',
        name: 'Multi-Tooth Helical Milling Cutter',
        role: 'High-speed multi-point rotary cutting tool shearing metal chips intermittently as the workpiece feeds past.',
      },
      mill_handwheels: {
        id: 'mill_handwheels',
        name: '3-Axis Feed Handwheels & Dials',
        role: 'Graduated micrometer handwheels enabling manual X, Y, and Z leadscrew feed control to thousandth-inch tolerances.',
      },
    },
  },
  {
    id: 'drilling',
    label: 'Drilling Machine',
    camera: {
      position: [-1.35, 3.35, 6.2],
      target: [0.05, 2.35, 0],
    },
    parts: {
      base: {
        id: 'base',
        name: 'Structural Foundation — Cast-Iron Base Plate',
        role: 'Material: Grey Cast Iron (FG 260) | Flatness: ±0.02 mm',
      },
      column: {
        id: 'column',
        name: 'Vertical Support — Cylindrical Pillar Column',
        role: 'Deflection Limit: δ = F·L³ / (3·E·I)',
      },
      table: {
        id: 'table',
        name: 'Workholding Support — Adjustable Worktable & Clamp',
        role: 'Clamping: Split-collar friction lock',
      },
      workpiece: {
        id: 'workpiece',
        name: 'Target Specimen — Workpiece & Brass Vise Block',
        role: 'Clamping Force ≥ 2.5 × Cutting Torque',
      },
      head: {
        id: 'head',
        name: 'Power Transmission — Drill Head & Belt Drive Housing',
        role: 'Spindle Speed: N = (1000 · V) / (π · D) RPM',
      },
      motor: {
        id: 'motor',
        name: 'Prime Mover — Rear Electric Induction Motor',
        role: 'Power: 1.5 kW (2 HP) • 1440 RPM Synchronous',
      },
      handle: {
        id: 'handle',
        name: 'Manual Feed Mechanism — 3-Spoke Capstan Feed Handle',
        role: 'Linear Feed: Δz = r_pinion · θ_handle',
      },
      spindle: {
        id: 'spindle',
        name: 'Rotating Assembly — Quill & 3-Jaw Keyed Chuck',
        role: 'Chuck Capacity: 1.5 – 16 mm shank',
      },
      drillbit: {
        id: 'drillbit',
        name: 'Cutting Tool — Helical Twist Drill Bit',
        role: 'Point Angle: 118° | Helix Angle: 30°',
      },
    },
  },
  {
    id: 'lathe',
    label: 'Lathe Machine',
    camera: {
      position: [-0.35, 2.35, 7.6],
      target: [-0.2, -0.1, 0],
    },
    parts: {
      lathe_base: {
        id: 'lathe_base',
        name: 'Pedestal Base & Chip Tray',
        role: 'Heavy cast-iron pedestal legs and wide swarf/coolant drip pan providing rigid vibration damping.',
      },
      lathe_bedways: {
        id: 'lathe_bedways',
        name: 'Lathe Bedways & Leadscrew',
        role: 'Precision-ground cast bed with parallel guide rails, brass threading leadscrew, and power feed rod.',
      },
      lathe_headstock: {
        id: 'lathe_headstock',
        name: 'Headstock & Speed Gearbox',
        role: 'Houses the main spindle bearings and multi-speed gear train controlled by three rotary brass speed dials.',
      },
      lathe_chuck: {
        id: 'lathe_chuck',
        name: '3-Jaw Self-Centering Chuck',
        role: 'Scroll-plate chuck with three synchronized stepped steel jaws for concentric clamping of cylindrical stock.',
      },
      lathe_workpiece: {
        id: 'lathe_workpiece',
        name: 'Cylindrical Workpiece',
        role: 'Machined bar stock held between the 3-jaw chuck and tailstock center for external turning and facing.',
      },
      lathe_carriage: {
        id: 'lathe_carriage',
        name: 'Carriage & Tool Post Assembly',
        role: 'Traverses along the bedways via the apron handwheel; supports the cross-slide, compound rest, and cutting tool post.',
      },
      lathe_tailstock: {
        id: 'lathe_tailstock',
        name: 'Tailstock & Live Center',
        role: 'Clamps along the bedways to support long workpieces with a retractable quill, conical center, and handwheel.',
      },
    },
  },
  {
    id: 'taper_turning',
    label: 'Taper Turning',
    camera: {
      position: [8.72, 4.62, 11.28],
      target: [2.4, -0.2, 1],
    },
    parts: {
      taper_bed_headstock: {
        id: 'taper_bed_headstock',
        name: 'Lathe Bed & Geared Headstock',
        role: 'Rigid headstock spindle and ground bed guideways driving concentric rotation for precision conical taper turning.',
      },
      taper_chuck_workpiece: {
        id: 'taper_chuck_workpiece',
        name: '3-Jaw Chuck & Conical Tapered Workpiece',
        role: 'Spins the billet while progressive angled passes machine a linear taper from major diameter D down to minor diameter d.',
      },
      taper_compound_rest: {
        id: 'taper_compound_rest',
        name: 'Swiveled Compound Rest (Angle α Scale)',
        role: 'Graduated protractor base swiveled to half-taper angle α = tan⁻¹((D − d) / 2L) to guide steep short tapers.',
      },
      taper_tool: {
        id: 'taper_tool',
        name: 'Single-Point Taper Cutting Tool',
        role: 'Traverses along the inclined compound slide vector (cos α, sin α) to generate an accurate conical surface.',
      },
      taper_carriage: {
        id: 'taper_carriage',
        name: 'Carriage & Cross-Slide Assembly',
        role: 'Locks along the bed during compound-rest feeding or positions radial depth of cut between successive taper passes.',
      },
      taper_tailstock: {
        id: 'taper_tailstock',
        name: 'Offset Tailstock (Set-Over Mechanism)',
        role: 'Transversely shifts the tailstock body by S = L·(D − d)/(2l) to turn gentle external tapers between centers.',
      },
    },
  },
] as const;

export function getModelSpec(modelId: HardwareModelId): HardwareModelSpec {
  return HARDWARE_MODELS.find((m) => m.id === modelId) ?? HARDWARE_MODELS[0];
}
