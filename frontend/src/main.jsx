import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import SidekickWidget from "./SidekickWidget.jsx";
import AdminApp from "./Admin.jsx";
import BillingPage from "./Billing.jsx";
import EmailTrackingApp from "./EmailTracking.jsx";
import AIEmployeePage from "./AIEmployeePage.jsx";

const path = window.location.pathname;
const isAdminRoute = path === "/admin" || path.startsWith("/admin/");
const isBillingRoute = path === "/billing" || path.startsWith("/billing/");
const isEmailTrackingRoute = path.toLowerCase() === "/emailtracking" || path.toLowerCase() === "/emailtracking/";
const isAIEmployeeRoute = path.toLowerCase() === "/ai-employee" || path.toLowerCase() === "/ai-employee/";
if (isAIEmployeeRoute) document.documentElement.classList.add("flowbot-app-shell");

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    {isAdminRoute ? <AdminApp /> : isBillingRoute ? <BillingPage /> : isEmailTrackingRoute ? <EmailTrackingApp /> : isAIEmployeeRoute ? <AIEmployeePage /> : <><App /><SidekickWidget /></>}
  </React.StrictMode>
);
