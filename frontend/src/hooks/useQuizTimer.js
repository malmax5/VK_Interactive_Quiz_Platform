import { useEffect, useState } from 'react';

export const useQuizTimer = (initialSeconds) => {
  const [seconds, setSeconds] = useState(initialSeconds || 0);

  useEffect(() => {
    setSeconds(initialSeconds || 0);
  }, [initialSeconds]);

  useEffect(() => {
    if (!seconds) return undefined;
    const timerId = setInterval(() => {
      setSeconds((prev) => Math.max(prev - 1, 0));
    }, 1000);
    return () => clearInterval(timerId);
  }, [seconds]);

  return { seconds, setSeconds };
};
