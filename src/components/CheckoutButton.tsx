import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { applyChanges, stockChanges, type LineChange } from '../lib/cartCheck';
import { anyPaid } from '../lib/prepaidCheckout';
import { browserStores, readPendingCheckouts } from '../lib/userStorage';
import { CartChangeDialog } from './ConfirmDialog';

/** Cart to checkout. Checks stock first and asks before anything leaves the cart. Nothing is held yet. */
export function CheckoutButton({ className, onGo, children }: { className: string; onGo?: () => void; children: ReactNode }) {
  const { items, isOpen, checkStock, changeItems } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [changes, setChanges] = useState<LineChange[] | null>(null);
  const go = () => { onGo?.(); navigate('/checkout'); };

  /** The button is gone, or the cart drawer closed (it slides out with the button still in it): the shopper went elsewhere. */
  const left = useRef(false);
  useEffect(() => () => { left.current = true; }, []);
  useEffect(() => { if (!isOpen) left.current = true; }, [isOpen]);

  const check = async () => {
    if (checking) return;
    left.current = false;
    setChecking(true);
    const found = stockChanges(items, await checkStock());
    // Sold out because they bought it, and the cart hasn't heard yet: checkout shows that order.
    const bought = found.length > 0 && await anyPaid(readPendingCheckouts(browserStores().local, user?.id), Date.now());
    setChecking(false);
    if (left.current) return;
    if (found.length && !bought) setChanges(found);
    else go();
  };

  return (
    <>
      <button type="button" onClick={() => { void check(); }} aria-disabled={checking} className={`${className} aria-disabled:opacity-50`}>
        {checking ? 'Checking stock…' : children}
      </button>
      {changes && (
        <CartChangeDialog
          items={items}
          changes={changes}
          onAgree={() => { changeItems((prev) => applyChanges(prev, changes)); setChanges(null); go(); }}
          onClose={() => setChanges(null)}
        />
      )}
    </>
  );
}
