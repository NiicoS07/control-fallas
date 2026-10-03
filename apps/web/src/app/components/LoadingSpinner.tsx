import { RefreshCw } from "lucide-react";

interface LoadingSpinnerProps {
  message?: string;
  fullScreen?: boolean;
}

export default function LoadingSpinner({
  message = "Cargando...",
  fullScreen = true
}: LoadingSpinnerProps) {
  const containerClass = fullScreen
    ? "flex items-center justify-center min-h-screen"
    : "flex items-center justify-center h-64";

  return (
    <div className={containerClass}>
      <div className="flex flex-col items-center gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-[var(--brand-primary)]" />
        <p className="text-gray-600">{message}</p>
      </div>
    </div>
  );
}
