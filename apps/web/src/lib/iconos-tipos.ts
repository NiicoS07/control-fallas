import {
  MonitorSpeaker,
  Laptop,
  Monitor,
  Microscope,
  Printer,
  Presentation,
  Tablet,
  Smartphone,
  Keyboard,
  Mouse,
  Webcam,
  Headphones,
  Speaker,
  Cpu,
  HardDrive,
  Router,
  Wifi,
  Projector,
  Camera,
  Cable,
  Plug,
  Server,
  Database,
  type LucideIcon,
} from "lucide-react";

export type IconoTipoKey =
  | "monitor-speaker"
  | "laptop"
  | "monitor"
  | "microscope"
  | "printer"
  | "presentation"
  | "tablet"
  | "smartphone"
  | "keyboard"
  | "mouse"
  | "webcam"
  | "headphones"
  | "speaker"
  | "cpu"
  | "hard-drive"
  | "router"
  | "wifi"
  | "projector"
  | "camera"
  | "cable"
  | "plug"
  | "server"
  | "database";

export const ICONOS_TIPOS_MAP: Record<IconoTipoKey, LucideIcon> = {
  "monitor-speaker": MonitorSpeaker,
  laptop: Laptop,
  monitor: Monitor,
  microscope: Microscope,
  printer: Printer,
  presentation: Presentation,
  tablet: Tablet,
  smartphone: Smartphone,
  keyboard: Keyboard,
  mouse: Mouse,
  webcam: Webcam,
  headphones: Headphones,
  speaker: Speaker,
  cpu: Cpu,
  "hard-drive": HardDrive,
  router: Router,
  wifi: Wifi,
  projector: Projector,
  camera: Camera,
  cable: Cable,
  plug: Plug,
  server: Server,
  database: Database,
};

export const ICONOS_TIPOS_LABELS: Record<IconoTipoKey, string> = {
  "monitor-speaker": "Monitor con bocinas",
  laptop: "Laptop",
  monitor: "Monitor",
  microscope: "Microscopio",
  printer: "Impresora",
  presentation: "Presentación",
  tablet: "Tablet",
  smartphone: "Teléfono",
  keyboard: "Teclado",
  mouse: "Mouse",
  webcam: "Cámara web",
  headphones: "Audífonos",
  speaker: "Bocina",
  cpu: "CPU/Procesador",
  "hard-drive": "Disco duro",
  router: "Router",
  wifi: "WiFi",
  projector: "Proyector",
  camera: "Cámara",
  cable: "Cable",
  plug: "Enchufe/Conector",
  server: "Servidor",
  database: "Base de datos",
};

export function getIconoComponent(iconKey: string): LucideIcon {
  return ICONOS_TIPOS_MAP[iconKey as IconoTipoKey] || MonitorSpeaker;
}
