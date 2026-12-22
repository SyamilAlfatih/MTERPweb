import { LucideIcon } from "lucide-react";

interface ButtonProps {
  title: string;
  onClick?: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  variant?:
    | "primary"
    | "secondary"
    | "success"
    | "danger"
    | "warning"
    | "outline";
  size?: "small" | "medium" | "large";
  loading?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
  iconPosition?: "left" | "right";
  fullWidth?: boolean;
  style?: React.CSSProperties;
  className?: string;
  type?: "button" | "submit" | "reset";
}

export default function Button({
  title,
  onClick,
  variant = "primary",
  size = "medium",
  loading = false,
  disabled = false,
  icon: Icon,
  iconPosition = "left",
  fullWidth = false,
  style,
  className = "",
  type = "button",
}: ButtonProps) {
  const isDisabled = disabled || loading;

  const getIconSize = () => {
    switch (size) {
      case "small": return 16;
      case "medium": return 20;
      case "large": return 24;
      default: return 20;
    }
  };

  const baseClasses =
    "inline-flex items-center justify-center font-semibold outline-none transition-[transform,background-color,opacity,box-shadow] duration-150 ease-[var(--ease-out)] active:scale-[0.97] select-none";

  const sizeClasses = {
    small: "min-h-[44px] px-3.5 py-2 text-sm rounded-xl",
    medium: "min-h-[48px] px-4 py-3 text-base rounded-xl",
    large: "min-h-[54px] px-6 py-3.5 text-[17px] rounded-2xl",
  };

  const variantClasses = {
    primary: isDisabled
      ? "bg-primary text-white shadow-sm"
      : "bg-primary text-white shadow-sm [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-92",
    secondary: isDisabled
      ? "bg-bg-secondary text-text-primary"
      : "bg-bg-secondary text-text-primary [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-90",
    success: isDisabled
      ? "bg-semantic-success text-white shadow-sm"
      : "bg-semantic-success text-white shadow-sm [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-92",
    danger: isDisabled
      ? "bg-semantic-danger text-white shadow-sm"
      : "bg-semantic-danger text-white shadow-sm [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-92",
    warning: isDisabled
      ? "bg-semantic-warning text-white shadow-sm"
      : "bg-semantic-warning text-white shadow-sm [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-92",
    outline: isDisabled
      ? "bg-transparent text-primary border border-border-light"
      : "bg-transparent text-primary border border-primary/40 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary-bg",
  };

  const stateClasses = [
    fullWidth ? "w-full" : "",
    isDisabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
    className
  ].filter(Boolean).join(" ");

  return (
    <button
      type={type}
      className={`${baseClasses} ${sizeClasses[size]} ${variantClasses[variant]} ${stateClasses}`}
      onClick={onClick}
      disabled={isDisabled}
      style={style}
    >
      {loading ? (
        <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
      ) : (
        <span className="flex items-center justify-center">
          {Icon && iconPosition === "left" && (
            <Icon size={getIconSize()} style={{ marginRight: 8 }} />
          )}
          <span>{title}</span>
          {Icon && iconPosition === "right" && (
            <Icon size={getIconSize()} style={{ marginLeft: 8 }} />
          )}
        </span>
      )}
    </button>
  );
}
