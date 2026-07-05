import { Switch, Route, Router as WouterRouter, Link, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import HourlyView from "@/pages/HourlyView";
import HistoricalView from "@/pages/HistoricalView";

const queryClient = new QueryClient();

function TabNav() {
  const [location] = useLocation();
  const tabs = [
    { path: "/",         label: "📊 Live",       exact: true  },
    { path: "/hourly",   label: "⏰ Hourly",      exact: false },
    { path: "/history",  label: "📅 Historical",  exact: false },
  ];
  return (
    <div className="lsn-tabnav">
      {tabs.map(t => {
        const active = t.exact ? location === t.path : location.startsWith(t.path);
        return (
          <Link key={t.path} href={t.path} className={`lsn-tabnav-item${active ? " active" : ""}`}>
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}

function Router() {
  return (
    <>
      <TabNav />
      <Switch>
        <Route path="/"        component={Dashboard}      />
        <Route path="/hourly"  component={HourlyView}     />
        <Route path="/history" component={HistoricalView} />
        <Route component={NotFound} />
      </Switch>
    </>
  );
}

function App() {
  return (
    <ThemeProvider defaultTheme="dark" storageKey="vite-ui-theme">
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
