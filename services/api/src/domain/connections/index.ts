/**
 * Connections to providers: chapter 18b section 3.1, chapter 21 section 16, chapter 27 section 16.
 *
 *   findConnection, showConnection(s)   the record as every operation of `connection` answers it
 *   showDetail                          `connection.get`
 *   readCatalog                         `connection.catalog`
 *   openConnection, renewConnection     `connection.connect` and `connection.reconnect`
 *   askForCheck, changeConnection,      the other changes of a connection that is there
 *     pauseConnection, resumeConnection, sayDisconnect, disconnect
 *   storeConnection,                    what the return address of a consent (`plugin.ts`) does with a finished
 *     refusalOfConnecting               one
 *   holdTasks, releaseTasks             the tasks that wait while a connection does not work
 *   findConnector, showConnector(s) ... the platform's own apps, for `connector` of the admin server
 */
export { adapters, givesOf, limitsOf } from './adapters.ts';
export { checkCredential, partsOf } from './app-parts.ts';
export { platformApps } from './apps.ts';
export { readCatalog, unavailable } from './catalog.ts';
export {
  askForCheck,
  changeConnection,
  disconnect,
  nameOf,
  pauseConnection,
  resumeConnection,
  sayDisconnect,
} from './change.ts';
export { type ChangeAhead, changesAhead, changesOf, changeWarningDays } from './changes.ts';
export {
  type Following,
  openConnection,
  type ReturnAddress,
  refusalOfConnecting,
  renewConnection,
  storeConnection,
} from './connect.ts';
export {
  type ConnectorFacts,
  connectorPage,
  connectorsInUse,
  connectorsWithoutCredential,
  findConnector,
  holdsNoCredential,
  sayConnected,
  shareQuota,
  showConnector,
  showConnectorDetail,
  showConnectors,
  switchConnector,
} from './connectors.ts';
export { showDetail } from './detail.ts';
export {
  type ConnectionRow,
  type ConnectionUse,
  findConnection,
  providerName,
  servesProduct,
  showConnection,
  showConnections,
  usedByProduct,
  usesOf,
} from './record.ts';
export { type ConnectionWait, connectionWaits, holdTasks, releaseTasks } from './waiting.ts';
