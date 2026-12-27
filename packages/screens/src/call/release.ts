/** Which answers a release has. A line that goes by the state of its record has both. */
export const stateOfRelease = (release: string) => ({
  asks: release === 'confirm' || release === 'by_state',
  waitsForPerson: release === 'person' || release === 'by_state',
});
