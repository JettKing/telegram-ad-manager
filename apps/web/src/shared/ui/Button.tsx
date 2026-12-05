import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  icon?: ReactNode;
};

export default function Button({ variant = "secondary", icon, className = "", type = "button", children, ...props }: ButtonProps) {
  return <button type={type} className={`app-button app-button-${variant}${className ? ` ${className}` : ""}`} {...props}>
    {icon}
    {children}
  </button>;
}
