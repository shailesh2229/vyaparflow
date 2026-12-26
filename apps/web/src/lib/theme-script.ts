/** Runs in <head> before anything is painted, so a dark page never flashes white. */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("vyapar.theme"),d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.dataset.theme="dark"}catch(e){}})()`;
