import { useEffect, useState } from "react";
import { deviceTime } from "./media";

/** Relógio do sistema do aparelho, atualizado na virada de cada minuto. */
export function DeviceClock({ showDate }: { showDate: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function sync() {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(sync, 60_000 - (current.getTime() % 60_000));
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return <strong>{deviceTime(now, showDate)}</strong>;
}
