import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { App } from "./App";
import "./styles.css";

const DesignPreview = import.meta.env.DEV ? lazy(() => import("./pages/DesignPreview")) : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<p role="status">Загрузка…</p>}>
        <Routes>
          {DesignPreview && <Route path="/design-preview" element={<DesignPreview />} />}
          <Route path="*" element={<App />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
