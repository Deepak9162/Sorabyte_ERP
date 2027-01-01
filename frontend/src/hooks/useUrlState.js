import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Syncs an in-page tab/view state with a URL query parameter so browser/mobile
 * Back & Forward buttons step back through views cleanly and refresh preserves state.
 */
export const useUrlTab = (paramName, defaultValue, allowedValues = null) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get(paramName);
  const isValid =
    raw !== null &&
    raw !== '' &&
    (!Array.isArray(allowedValues) || allowedValues.includes(raw));
  const value = isValid ? raw : defaultValue;

  const setValue = useCallback(
    (nextValue) => {
      const resolved = typeof nextValue === 'function' ? nextValue(value) : nextValue;
      const safe =
        !Array.isArray(allowedValues) || allowedValues.includes(resolved)
          ? resolved
          : defaultValue;

      if (safe === value) return;

      const next = new URLSearchParams(searchParams);
      if (safe === defaultValue) {
        next.delete(paramName);
      } else {
        next.set(paramName, safe);
      }
      setSearchParams(next, { replace: false });
    },
    [allowedValues, defaultValue, paramName, searchParams, setSearchParams, value]
  );

  return [value, setValue];
};
