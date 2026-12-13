import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export default function Topbar({ children }: { children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link className="brand" to="/">Play<span>Karo</span></Link>
      {children}
    </header>
  );
}
