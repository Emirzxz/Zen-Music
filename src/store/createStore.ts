import { useRef, useSyncExternalStore } from 'react';

type Listener = () => void;

export interface StoreApi<S> {
  getState: () => S;
  setState: (partial: Partial<S> | ((prev: S) => Partial<S>)) => void;
  subscribe: (listener: Listener) => () => void;
}

export function createStore<S extends object>(initialState: S): StoreApi<S> {
  let state = initialState;
  const listeners = new Set<Listener>();

  const getState = () => state;

  const setState: StoreApi<S>['setState'] = (partial) => {
    const nextPartial = typeof partial === 'function' ? partial(state) : partial;
    let changed = false;
    for (const key of Object.keys(nextPartial) as Array<keyof S>) {
      if (!Object.is(state[key], nextPartial[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    state = { ...state, ...nextPartial };
    listeners.forEach((l) => l());
  };

  const subscribe = (listener: Listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { getState, setState, subscribe };
}

export function useStoreSelector<S extends object, U>(
  store: StoreApi<S>,
  selector: (state: S) => U
): U {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;

  return useSyncExternalStore(
    store.subscribe,
    () => selectorRef.current(store.getState()),
    () => selectorRef.current(store.getState())
  );
}
