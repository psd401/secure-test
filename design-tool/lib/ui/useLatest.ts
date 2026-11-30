"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A ref that always holds the latest `value`, for callbacks made once (a
 * listener, a timer, an editor's onChange) that must read the current prop.
 *
 * Updated in a layout effect, after the render commits, rather than during
 * render: React's rules (`react-hooks/refs`) forbid writing a ref while
 * rendering, because a render may be thrown away. Layout effects run before
 * any passive effect and before the browser paints, so an event handler or
 * a `useEffect` reading `.current` sees this render's value.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
