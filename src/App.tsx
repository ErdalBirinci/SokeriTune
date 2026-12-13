import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import Landing from './pages/Landing';
import Simulator from './pages/Simulator';

function ScrollToTop() {
  const location = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname]);
  return null;
}

export default function App() {
  const location = useLocation();
  return (
    <>
      <ScrollToTop />
      {location.pathname !== '/app' ? (
        <a
          className="family-link"
          href="https://erdalbirinci.github.io/SokeriLabs/"
          aria-label="Sokeri Labs home"
        >
          Sokeri Labs
        </a>
      ) : null}
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<Simulator />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    </>
  );
}
