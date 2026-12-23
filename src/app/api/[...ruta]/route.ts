import { apiDeOufit } from "@/servidor";

const atender = (peticion: Request) => apiDeOufit()(peticion);

export { atender as GET, atender as POST };
