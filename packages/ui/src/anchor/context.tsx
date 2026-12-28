import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react';
import type { HostInstance } from 'react-native';
import type {
  Anchored,
  AnchorKind,
  AnchorRegistry,
  Box,
  FieldReading,
  Reading,
  ShownCall,
} from './registry.ts';

const Registry = createContext<AnchorRegistry | null>(null);
/** What is drawn inside a control is its label already, and what is inside `Unread` is nobody's to read. */
const Silence = createContext<'none' | 'texts' | 'all'>('none');

/** Around a page that an agent may be shown. Without it the pieces publish nothing. */
export function AnchorProvider({ registry, children }: { registry: AnchorRegistry; children: ReactNode }) {
  return <Registry value={registry}>{children}</Registry>;
}
export const useAnchorRegistry = (): AnchorRegistry | null => useContext(Registry);

/** Around a value that is shown once or is secret: nothing inside can be marked or read. */
export function Unread({ children }: { children: ReactNode }) {
  return <Silence value="all">{children}</Silence>;
}

/** Around the inside of a control. Its words are published as its label. */
export function InControl({ children }: { children: ReactNode }) {
  return useContext(Silence) === 'all' ? children : <Silence value="texts">{children}</Silence>;
}

export interface AnchorOptions {
  /** The test id: `<kind>-<id>` for a row of a record (18a section 6). */
  anchor?: string | undefined;
  label: string;
  kind: AnchorKind;
  level?: number | undefined;
  call?: ShownCall | undefined;
  field?: (() => FieldReading | null) | undefined;
}

function measure(node: HostInstance | null): Promise<Box | null> {
  return new Promise((done) => {
    if (node === null) return done(null);
    node.measureInWindow((x, y, width, height) =>
      done(width === 0 && height === 0 ? null : { x, y, width, height }),
    );
  });
}

/** Publishes a piece. Its `ref` and `testID` go to the element that is drawn. */
export function useAnchor(options: AnchorOptions) {
  const registry = useContext(Registry);
  const silent = useContext(Silence) === 'all';
  const ref = useRef<HostInstance | null>(null);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  // What can only be read is no anchor: a part without a name of its own cannot be asked for.
  const wanted = registry !== null && !silent && (options.kind !== 'part' || options.anchor !== undefined);
  useEffect(() => {
    if (!wanted || registry === null) return;
    const anchored: Anchored = {
      get testId() {
        return latest.current.anchor ?? null;
      },
      get label() {
        return latest.current.label;
      },
      get kind() {
        return latest.current.kind;
      },
      get level() {
        return latest.current.level;
      },
      get call() {
        return latest.current.call;
      },
      field: () => latest.current.field?.() ?? null,
      measure: () => measure(ref.current),
      focus: () => ref.current?.focus(),
      isAt: (element) => element !== null && element === ref.current,
    };
    return registry.add(anchored);
  }, [registry, wanted]);
  return { ref, testID: options.anchor };
}

/** Publishes what a piece says. `read` is called when somebody looks. */
export function useReadable(read: () => Reading | null, control = false): void {
  const registry = useContext(Registry);
  const silence = useContext(Silence);
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  const wanted = registry !== null && (silence === 'none' || (control && silence === 'texts'));
  useEffect(() => {
    if (wanted && registry !== null) return registry.addReadable(() => latest.current());
  }, [registry, wanted]);
}
