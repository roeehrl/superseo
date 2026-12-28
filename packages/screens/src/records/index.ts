/** The pieces that say the same of a record on every screen. Chapter 18a section 5. */
export {
  type Actor,
  ActorName,
  DecidedWithoutYou,
  type DecidedWithoutYouProps,
  DecisionWaits,
  HeldForYou,
  type Left,
  RouteMark,
  TierMark,
  type Urgency,
  UrgencyMark,
  useLeftWords,
  type WaitingDecision,
  WentOutByItself,
} from './chips.tsx';
export { CopyButton, type CopyButtonProps } from './copy.tsx';
export { type CsvCell, type CsvOptions, toCsv } from './csv.ts';
export { type RunsAlone, type RunsAloneProps, RunsAloneUntil, runwayEvents } from './horizon.tsx';
export { RecordLink, type RecordLinkProps, useRecordAddress } from './link.tsx';
export { dayIn, midnightOf, plusDays, startOfDay } from './moment.ts';
export { type Notice, NoticeRow, type NoticeRowProps } from './notice.tsx';
export { MissingNumber, type NumberGone, SourceMark, type SourceMarkProps } from './number.tsx';
export { cleanOutsideLabel, Outside, type OutsideProps, type OutsideText } from './outside.tsx';
export { type StandingNamed, useStandingName } from './standing.ts';
export { RecordWay, type RecordWayProps, type RunStep, RunWay } from './way.tsx';
