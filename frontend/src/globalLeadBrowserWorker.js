export function createGlobalLeadBrowserWorker(){
  return new Worker(new URL("./globalLeadBrowserWorkerThread.js",import.meta.url),{type:"module"});
}
