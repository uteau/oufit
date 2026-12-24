import { apiDeOufit } from "@/servidor";

const atender = (peticion: Request) => apiDeOufit()(peticion);

export { atender as DELETE, atender as GET, atender as PATCH, atender as POST, atender as PUT };
