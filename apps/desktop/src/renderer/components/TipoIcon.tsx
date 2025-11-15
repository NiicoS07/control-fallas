import React from "react";
import { getIconoComponent } from "../lib/iconos-tipos";
import type { LucideProps } from "lucide-react";

interface TipoIconProps extends Omit<LucideProps, "ref"> {
  iconName: string;
}

export function TipoIcon({ iconName, ...props }: TipoIconProps): React.ReactElement {
  const IconComponent = getIconoComponent(iconName);
  return <IconComponent {...props} />;
}
