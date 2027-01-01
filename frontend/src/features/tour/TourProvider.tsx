import { createContext, useContext, useState } from "react";

import { useSaveTour } from "../../api/hooks";
import { Tour } from "./Tour";
import { TOUR_STEPS } from "./steps";

const TourContext = createContext<{ start: () => void }>({
  start: () => undefined,
});

/** Ask for the tour from anywhere (the account menu, the Help page). */
export const useTour = () => useContext(TourContext);

/** Shows the tour when it is asked for, from the account menu or the Help page. It never opens by
 *  itself: a new person has just answered questions, and the dashboard shows what to do next. */
export function TourProvider({ children }: { children: React.ReactNode }) {
  const save = useSaveTour();
  const [active, setActive] = useState(false);

  const close = () => {
    setActive(false);
    save.mutate(true);
  };

  return (
    <TourContext.Provider value={{ start: () => setActive(true) }}>
      {children}
      {active && <Tour steps={TOUR_STEPS} onClose={close} />}
    </TourContext.Provider>
  );
}
