import { ANSWER_LIMIT_MS } from './timeLimit';

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';

/** The try on its way: whoever asks meanwhile shares it. */
let loading: Promise<boolean> | null = null;

/** True once Razorpay can open. False after an error or 15 seconds, and then the next call tries again. */
export function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  loading ??= new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    const done = () => {
      clearTimeout(timer);
      // A tag given up on can still answer: not over the try after it.
      script.onload = null;
      script.onerror = null;
      loading = null;
      const loaded = Boolean(window.Razorpay);
      if (!loaded) script.remove();
      resolve(loaded);
    };
    const timer = setTimeout(done, ANSWER_LIMIT_MS);
    script.src = SRC;
    script.async = true;
    script.onload = done;
    script.onerror = done;
    document.body.appendChild(script);
  });
  return loading;
}
