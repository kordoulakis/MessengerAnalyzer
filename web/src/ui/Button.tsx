import type { ButtonHTMLAttributes } from "react";

export function Button({
  variant = "secondary",
  className,
  type = "button",
  ...rest
}: { variant?: "primary" | "secondary" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = `btn btn-${variant}${className ? ` ${className}` : ""}`;
  return <button type={type} className={cls} {...rest} />;
}
