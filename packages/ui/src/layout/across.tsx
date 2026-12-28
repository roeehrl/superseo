import { createContext, type ReactNode, useContext } from 'react';

const Context = createContext<'row' | 'column'>('column');

/** Around what stands side by side. */
export const InRow = ({ children }: { children: ReactNode }) => <Context value="row">{children}</Context>;
/** Around what stands one under the other. */
export const InColumn = ({ children }: { children: ReactNode }) => (
  <Context value="column">{children}</Context>
);

/** Whether this stands side by side with others. */
export const useIsInRow = (): boolean => useContext(Context) === 'row';

/** How a button or a chip keeps its own width: in a column at its start, and in a row where the row puts it. */
export const useOwnWidth = (): { alignSelf: 'auto' | 'flex-start' } => ({
  alignSelf: useContext(Context) === 'row' ? 'auto' : 'flex-start',
});
