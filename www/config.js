// Configuração pública do Hub. A chave "publishable" foi feita para ficar no navegador:
// os dados são protegidos pelas regras de acesso (RLS) do banco e pelo login.
window.HUB_CONFIG = {
  supabaseUrl: "https://gybdgrfklukgrsfomrey.supabase.co",
  supabaseKey: "sb_publishable_gNqnWw9w3gPL9ZaUQJiSvA_DqgjmDak",
  sistemas: {
    helpdesk: "https://chamados.grupozerbini.com.br",
    ativos: "https://ativos.grupozerbini.com.br",
    compras: "https://compras.grupozerbini.com.br",
    fornecedores: "https://fornecedores.grupozerbini.com.br",
    metricas: "https://metricas.grupozerbini.com.br",          // ← endereço do dashboard de métricas
    reenvios: "https://reenvios.grupozerbini.com.br"
  },
  // Fornecedores e Despesas de TI: fica no projeto Supabase do Compras (tabelas gf_),
  // com login próprio: e-mail + senha + código do app autenticador
  fornecedores: {
    supabaseUrl: "https://ypegracrmbiuvvhlxzyh.supabase.co",
    supabaseKey: "sb_publishable_UgRoKycz5-Cy5OVUDimL5g_I190bEJH"
  },
  // Métricas Marketplace: usa a API do dashboard de métricas (login próprio + app autenticador).
  // Nenhuma chave fica aqui: o Hub só recebe o resumo depois do login.
  metricas: {
    apiUrl: "https://metricas.grupozerbini.com.br/api/data"   // ← mesmo endereço + /api/data
  },
  // Sistema de Reenvios (SAC): projeto Supabase próprio, login com e-mail e senha do sistema de reenvios.
  // A chave é a pública (anon) que o próprio site de reenvios já usa no navegador.
  reenvios: {
    supabaseUrl: "https://setlzvnwjieofattlzuh.supabase.co",
    supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNldGx6dm53amllb2ZhdHRsenVoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2OTM3NjIsImV4cCI6MjA5NDI2OTc2Mn0.jqyihxb52YS6nfpTIvd4X__SYXlW4JEZ2VoM1-EVSzY"
  }
};
