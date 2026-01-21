import { is } from 'effector';
import { Lens } from './lens';

// Check if a value is a lens (has __type: 'lens')
const isLens = (val: unknown): val is Lens => {
  if (!val || typeof val !== 'object') return false;
  return (
    (val as { __type: unknown }).__type === 'lens' ||
    (is.store((val as Lens).source) &&
      is.store((val as Lens).id) &&
      Array.isArray((val as Lens).path))
  );
};

export function serialize(instance: unknown): unknown {
  if (is.store(instance)) {
    return instance.getState();
  }
  if (Array.isArray(instance)) {
    return instance.map(serialize);
  }
  if (instance && typeof instance === 'object') {
    const res: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(instance)) {
      if (typeof val === 'function') continue;
      if (key.startsWith('__')) continue;
      if (key === 'config') continue;

      // Skip lenses (input, facets, etc.) to avoid circular serialization
      if (isLens(val)) {
        continue;
      }

      if (is.store(val)) {
        res[key] = val.getState();
      } else if (is.event(val)) {
        continue;
      } else {
        res[key] = serialize(val);
      }
    }
    return res;
  }
  return instance;
}
