import React from 'react';

interface CardProps {
  children: React.ReactNode;
  onClick?: () => void;
  style?: React.CSSProperties;
  className?: string;
}

export default function Card({ children, onClick, style, className = '' }: CardProps) {
  return (
    <div
      className={`bg-bg-white rounded-[20px] p-4 shadow-sm border border-border-light transition-[border-color,box-shadow,transform] duration-150 ease-[var(--ease-out)] ${
        onClick
          ? 'cursor-pointer active:scale-[0.99] [@media(hover:hover)_and_(pointer:fine)]:hover:border-border-medium [@media(hover:hover)_and_(pointer:fine)]:hover:shadow-md'
          : ''
      } ${className}`}
      onClick={onClick}
      style={style}
    >
      {children}
    </div>
  );
}
