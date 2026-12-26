/** `connection` of the main registry: Connections to providers */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('connection', {
  'connection.catalog': unbuiltContract,
  'connection.list': unbuiltContract,
  'connection.get': unbuiltContract,
  'connection.connect': unbuiltContract,
  'connection.reconnect': unbuiltContract,
  'connection.check': unbuiltContract,
  'connection.update': unbuiltContract,
  'connection.pause': unbuiltContract,
  'connection.resume': unbuiltContract,
  'connection.disconnect': unbuiltContract,
});
