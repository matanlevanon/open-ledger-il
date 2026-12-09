import { Route, Routes } from 'react-router-dom';
import { ContractEditor } from './ContractEditor';
import { ContractPage } from './ContractPage';
import { StartContract } from './StartContract';

/** R25: /contracts/new, /contracts/:id/edit, /contracts/:id. R67: /contracts/start, the choice of template or your own PDF. */
export function ContractsRoutes() {
  return (
    <Routes>
      <Route path="start" element={<StartContract />} />
      <Route path="new" element={<ContractEditor />} />
      <Route path=":id/edit" element={<ContractEditor />} />
      <Route path=":id" element={<ContractPage />} />
    </Routes>
  );
}

export { ClientContracts } from './ClientContracts';
export { ContractTemplatesTab } from './ContractTemplatesTab';
