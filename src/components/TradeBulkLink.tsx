import { NavLink } from 'react-router-dom';

/** Outlined header control. Same destination as the old Trade text link. */
export function TradeBulkLink({ className = '', onClick }: { className?: string; onClick?: () => void }) {
  return (
    <NavLink
      to="/trade"
      onClick={onClick}
      className={`btn-ghost !px-3 !py-1.5 text-xs md:text-sm whitespace-nowrap ${className}`}
    >
      Trade & bulk
    </NavLink>
  );
}
