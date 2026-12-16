import {
  LayoutDashboard, CalendarCheck, CalendarRange, ListChecks, ShieldCheck, BadgeCheck, FileStack, Truck,
  CalendarDays, Images, Presentation, History, Settings, FileSpreadsheet, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  group: "visao" | "operacao" | "frentes" | "registros" | "sistema";
}

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, description: "Visão consolidada das três frentes", group: "visao" },
  { href: "/rotina", label: "Rotina diária", icon: CalendarCheck, description: "Atividades do dia e execução", group: "operacao" },
  { href: "/semanal", label: "Acompanhamento semanal", icon: CalendarRange, description: "Os 23 temas da semana", group: "operacao" },
  { href: "/acoes", label: "Plano de ação", icon: ListChecks, description: "Ações, prazos e responsáveis", group: "operacao" },
  { href: "/seguranca", label: "Segurança", icon: ShieldCheck, description: "Ocorrências, treinamentos, inspeções e atividades", group: "frentes" },
  { href: "/qualidade", label: "Qualidade", icon: BadgeCheck, description: "Defeitos, inspeções, documentos e NCs", group: "frentes" },
  { href: "/canhotos", label: "Canhotos", icon: FileStack, description: "Indicadores, CRECO e reuniões", group: "frentes" },
  { href: "/transportadoras", label: "Transportadoras", icon: Truck, description: "Pendências, contatos e aging", group: "frentes" },
  { href: "/cronograma", label: "Cronograma mensal", icon: CalendarDays, description: "Calendário operacional", group: "registros" },
  { href: "/evidencias", label: "Central de evidências", icon: Images, description: "Arquivos, fotos e álbuns", group: "registros" },
  { href: "/apresentacoes", label: "Apresentações", icon: Presentation, description: "Geração de apresentações executivas", group: "registros" },
  { href: "/historico", label: "Histórico", icon: History, description: "Auditoria de alterações", group: "sistema" },
  { href: "/importacao", label: "Importação de dados", icon: FileSpreadsheet, description: "Importar a planilha original", group: "sistema" },
  { href: "/configuracoes", label: "Configurações", icon: Settings, description: "Parâmetros, listas e identidade", group: "sistema" },
];

export const NAV_GROUPS: Record<NavItem["group"], string> = {
  visao: "Visão geral",
  operacao: "Operação",
  frentes: "Frentes",
  registros: "Registros",
  sistema: "Sistema",
};
