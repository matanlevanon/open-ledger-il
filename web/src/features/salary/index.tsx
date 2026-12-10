import { Route, Routes } from 'react-router-dom';
import { SalaryPage } from './SalaryPage';
import { SalaryReviewPage } from './SalaryReviewPage';

export function SalaryRoutes() {
  return (
    <Routes>
      <Route index element={<SalaryPage />} />
      <Route path="106/:id" element={<SalaryReviewPage kind="annual" />} />
      <Route path=":id" element={<SalaryReviewPage kind="slips" />} />
    </Routes>
  );
}
