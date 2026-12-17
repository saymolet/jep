import { useCallback, useLayoutEffect, useRef, useState } from "react";

export default function useFitText<T extends HTMLElement = HTMLElement>({
  minFontSize = 4,
  maxFontSize = 200,
  breakWordsBelow,
  maxBrokenFontSize = breakWordsBelow,
  refitKey,
}: {
  minFontSize?: number;
  maxFontSize?: number;
  /** If whole words only fit below this font size, let words break anywhere
   * instead (a long word in a narrow column stays readable). */
  breakWordsBelow?: number;
  /** Largest font size when words may break (default: breakWordsBelow). */
  maxBrokenFontSize?: number;
  /** Fit again when this changes: the text or the box's own size rules
   * changed (e.g. the answer appeared, or a hidden box was shown), which
   * the parent's ResizeObserver doesn't see. */
  refitKey?: string;
} = {}) {
  const [fontSize, setFontSize] = useState<string | undefined>(undefined);
  const ref = useRef<T>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const fit = useCallback(
    (el: HTMLElement) => {
      const search = (max: number) => {
        let lo = minFontSize;
        let hi = max;
        while (hi - lo > 0.5) {
          const mid = (lo + hi) / 2;
          el.style.fontSize = `${mid}px`;
          if (
            el.scrollHeight > el.clientHeight ||
            el.scrollWidth > el.clientWidth
          ) {
            hi = mid;
          } else {
            lo = mid;
          }
        }
        return lo;
      };
      if (breakWordsBelow !== undefined) {
        el.style.overflowWrap = "";
      }
      let size = search(maxFontSize);
      if (breakWordsBelow !== undefined && size < breakWordsBelow) {
        // Break only as much as needed: not too big.
        el.style.overflowWrap = "anywhere";
        size = search(maxBrokenFontSize ?? breakWordsBelow);
      }
      const result = `${size}px`;
      el.style.fontSize = result;
      setFontSize(result);
    },
    [minFontSize, maxFontSize, breakWordsBelow, maxBrokenFontSize],
  );

  // useLayoutEffect blocks the browser from painting until it completes.
  // State updates inside it trigger a synchronous re-render before paint.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    fit(el);

    // Observe the parent rather than the node itself. Changing the node's
    // fontSize changes its dimensions, which would re-trigger the observer
    // and cause a "ResizeObserver loop" warning. The parent's size reflects
    // the available space, which is what we actually want to refit on.
    const target = el.parentElement ?? el;
    const observer = new ResizeObserver(() => fit(el));
    observer.observe(target);
    observerRef.current = observer;

    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [fit, refitKey]);

  return { ref, fontSize };
}
