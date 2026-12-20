import { render } from "preact";
import { App } from "./app";
import { Solicitar } from "./public/agendar";
import { Landing } from "./public/landing";
import { Vitrine } from "./public/vitrine";
import "./styles.css";
import { voltarDoThelinkpays } from "./components/assinar-thelinkpays";

void voltarDoThelinkpays();

// Superfícies:
//   /            landing do encanador (vitrine + pedido)
//   /solicitar   solicitação pública em 3 passos
//   /agendar     alias de /solicitar (compat)
//   /p/<slug>    página pública de uma empresa (um link por empresa)
//   /painel      painel do dono (PIN na primeira entrada; modo piloto aberto)
const path = window.location.pathname;
if (path.startsWith("/solicitar") || path.startsWith("/agendar")) {
  render(<Solicitar />, document.getElementById("app")!);
} else if (path.startsWith("/p/")) {
  render(<Vitrine />, document.getElementById("app")!);
} else if (path === "/" || path === "") {
  render(<Landing />, document.getElementById("app")!);
} else {
  render(<App />, document.getElementById("app")!);
}
