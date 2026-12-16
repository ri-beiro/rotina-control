-- =====================================================================
-- Migration 003: configuração base (NÃO contém dados operacionais)
-- Frentes, 23 temas (nomes originais da aba "Semanal"), rotina original,
-- listas de opções e parâmetros. Nenhuma ação, pendência, evidência ou
-- resultado é criado aqui.
-- =====================================================================

insert into fronts (code, name, color, sort_order) values
  ('seguranca', 'Segurança', '#005EB8', 1),
  ('qualidade', 'Qualidade', '#00ACED', 2),
  ('canhotos',  'Canhotos',  '#7B5CD6', 3)
on conflict (code) do nothing;

-- auto_source: regra de apuração a partir dos módulos (ver lib/domain/weekly-sources.ts)
-- measure_type: pode ser ajustado em Configurações.
insert into themes (front_id, number, name, measure_type, auto_source)
select f.id, v.number, v.name, v.mt::measure_type, v.src
from (values
  ('seguranca', 1,  'Investigações de Acidentes',                       'quantitativo', 'safety_incidents'),
  ('seguranca', 2,  'Treinamentos Danone e ECLA',                       'quantitativo', 'safety_trainings:danone_ecla'),
  ('seguranca', 3,  'Sphera',                                           'quantitativo', 'safety_observations'),
  ('seguranca', 4,  'Masterplan',                                       'quantitativo', 'masterplan_items'),
  ('seguranca', 5,  'Treinamentos de Motoristas',                       'quantitativo', 'safety_trainings:motoristas'),
  ('seguranca', 6,  'DDS com Time ECLA e Danone',                       'quantitativo', 'activity_records:dds'),
  ('seguranca', 7,  'Inspeções de Segurança (Operação, Adm e pátio)',   'quantitativo', 'safety_inspections'),
  ('seguranca', 8,  'Road Safety',                                      'quantitativo', 'activity_records:road_safety'),
  ('seguranca', 9,  'Campanhas de Segurança',                           'quantitativo', 'activity_records:campanha_seguranca'),
  ('seguranca', 10, 'Reuniões de Segurança',                            'quantitativo', 'activity_records:reuniao_seguranca'),
  ('qualidade', 11, 'Defeitos Técnicos',                                'quantitativo', 'quality_defects'),
  ('qualidade', 12, 'Inspeções de Qualidade (Operação, Adm e pátio)',   'quantitativo', 'quality_inspections'),
  ('qualidade', 13, 'Documentações de Qualidade',                       'qualitativo',  'quality_documents'),
  ('qualidade', 14, 'Treinamentos de Qualidade DNN e ECLA',             'quantitativo', 'quality_trainings'),
  ('qualidade', 15, 'Ativações de Qualidade',                           'quantitativo', 'activity_records:ativacao_qualidade'),
  ('qualidade', 16, 'Não Conformidades',                                'quantitativo', 'quality_nonconformities'),
  ('qualidade', 17, 'Reuniões de Qualidade',                            'quantitativo', 'activity_records:reuniao_qualidade'),
  ('canhotos',  18, 'Pendências com Transportadoras',                   'quantitativo', 'carrier_pending_items'),
  ('canhotos',  19, 'Tratativas com Transportadoras',                   'quantitativo', 'carrier_contacts'),
  ('canhotos',  20, 'SLA das Transportadoras',                          'qualitativo',  null),
  ('canhotos',  21, 'Reuniões com Transportadoras',                     'quantitativo', 'activity_records:reuniao_transportadora'),
  ('canhotos',  22, 'Pendências Críticas',                              'quantitativo', 'carrier_pending_items:critical'),
  ('canhotos',  23, 'CRECO',                                            'qualitativo',  'creco_records')
) as v(front, number, name, mt, src)
join fronts f on f.code = v.front::front_code
on conflict (number) do nothing;

-- Rotina original. Recorrência:
--   business_days  = todo dia útil
--   weekly         = dias ISO (1 = segunda ... 5 = sexta)
--   monthly        = last_business_day | first_business_day
insert into daily_routine_templates
  (name, description, time_label, start_time, end_time, front_id, recurrence, sort_order, valid_from)
select v.name, v.descr, v.time_label, v.st::time, v.et::time,
       (select id from fronts where code = v.front::front_code), v.rec::jsonb, v.ord, date '2026-01-01'
from (values
  ('Checar ocorrências das últimas 24h',
   'Checar ocorrências das últimas 24h: acidentes, quase-acidentes e observações novas no Sphera.',
   '08:00–08:20', '08:00', '08:20', 'seguranca', '{"type":"business_days"}', 10),
  ('Checar defeitos técnicos e não conformidades',
   'Checar defeitos técnicos e não conformidades abertos no dia anterior; cobrar devolutivas da fábrica.',
   '08:20–08:40', '08:20', '08:40', 'qualidade', '{"type":"business_days"}', 20),
  ('Acompanhar o DDS (ECLA e Danone)',
   'Acompanhar o DDS (ECLA e Danone): tema, presença e desvios.',
   'Início do turno', null, null, 'seguranca', '{"type":"business_days"}', 30),
  ('Canhotos: cobrar transportadoras',
   'Canhotos: cobrar transportadoras com pendência, atualizar último contato e status; marcar as críticas.',
   '09:00–09:45', '09:00', '09:45', 'canhotos', '{"type":"business_days"}', 40),
  ('Executar inspeção ou treinamento do cronograma',
   'Executar a inspeção ou o treinamento previsto para o dia.',
   'Conforme cronograma', null, null, null, '{"type":"business_days"}', 50),
  ('Salvar evidências e atualizar ações',
   'Salvar evidências do dia, atualizar prazos e status das ações.',
   '17:00–17:20', '17:00', '17:20', null, '{"type":"business_days"}', 60),

  ('Reunião com a Joice', 'Reunião com a Joice.', 'Segunda-feira', null, null, null, '{"type":"weekly","weekdays":[1]}', 100),
  ('Apresentar resultados da semana anterior', 'Apresentar resultados da semana anterior.', 'Segunda-feira', null, null, null, '{"type":"weekly","weekdays":[1]}', 110),
  ('Registrar decisões, novas ações e prazos', 'Registrar decisões, novas ações e prazos.', 'Segunda-feira', null, null, null, '{"type":"weekly","weekdays":[1]}', 120),
  ('Planejar a semana', 'Planejar a semana.', 'Segunda-feira', null, null, null, '{"type":"weekly","weekdays":[1]}', 130),

  ('Inspeção de Segurança', 'Inspeção de Segurança.', 'Terça-feira', null, null, 'seguranca', '{"type":"weekly","weekdays":[2]}', 200),
  ('Atualização dos treinamentos', 'Atualização dos treinamentos Danone/ECLA, motoristas e Road Safety.', 'Terça-feira', null, null, 'seguranca', '{"type":"weekly","weekdays":[2]}', 210),

  ('Inspeção de Qualidade', 'Inspeção de Qualidade.', 'Quarta-feira', null, null, 'qualidade', '{"type":"weekly","weekdays":[3]}', 300),
  ('Revisão da documentação', 'Revisão da documentação.', 'Quarta-feira', null, null, 'qualidade', '{"type":"weekly","weekdays":[3]}', 310),
  ('Reunião com transportadoras ofensoras', 'Reunião ou contato estruturado com transportadoras ofensoras.', 'Quarta-feira', null, null, 'canhotos', '{"type":"weekly","weekdays":[3]}', 320),

  ('Atualizar Masterplan e campanhas/ativações', 'Atualizar Masterplan e campanhas/ativações.', 'Quinta-feira', null, null, null, '{"type":"weekly","weekdays":[4]}', 400),
  ('Fechar o acompanhamento semanal dos 23 temas', 'Fechar o acompanhamento semanal dos 23 temas.', 'Quinta-feira', null, null, null, '{"type":"weekly","weekdays":[4]}', 410),
  ('Consolidar canhotos, aging, valores e SLA', 'Consolidar canhotos, aging, valores e SLA.', 'Quinta-feira', null, null, 'canhotos', '{"type":"weekly","weekdays":[4]}', 420),

  ('Montar apresentação semanal', 'Montar apresentação semanal.', 'Sexta-feira', null, null, null, '{"type":"weekly","weekdays":[5]}', 500),
  ('Preparar material para revisão', 'Preparar material para revisão.', 'Sexta-feira', null, null, null, '{"type":"weekly","weekdays":[5]}', 510),

  ('Fechar CRECO consolidado', 'Último dia útil: fechar CRECO consolidado.', 'Último dia útil', null, null, 'canhotos', '{"type":"monthly","rule":"last_business_day"}', 600),
  ('Enviar cronograma consolidado do mês', 'Até o dia 02: enviar cronograma consolidado do mês.', 'Até o dia 02', null, null, null, '{"type":"monthly","rule":"first_business_day"}', 610)
) as v(name, descr, time_label, st, et, front, rec, ord)
where not exists (select 1 from daily_routine_templates);

insert into app_settings (key, value, description) values
  ('alerts', '{"action_due_soon_days": 3, "document_expiry_days": 30, "carrier_no_return_days": 7, "theme_stale_days": 7}',
   'Antecedência de alertas (dias)'),
  ('carrier_critical_rule', '{"min_days_open": 60, "min_amount": null}',
   'Sugestão automática de pendência crítica (o campo Crítica continua sendo decisão manual)'),
  ('holidays', '[]', 'Feriados adicionais (municipais/estaduais) no formato AAAA-MM-DD'),
  ('branding', '{"logo_path": null, "app_title": "Gestão Integrada"}', 'Identidade visual'),
  ('display', '{"default_front": "todas", "table_page_size": 25}', 'Preferências de exibição'),
  ('options', '{
     "incident_types": ["Acidente com afastamento", "Acidente sem afastamento", "Quase-acidente", "Incidente", "Acidente de trânsito"],
     "safety_training_categories": [{"value":"danone_ecla","label":"Danone e ECLA"},{"value":"motoristas","label":"Motoristas"},{"value":"road_safety","label":"Road Safety"},{"value":"outro","label":"Outro"}],
     "quality_training_categories": [{"value":"dnn","label":"DNN"},{"value":"ecla","label":"ECLA"},{"value":"outro","label":"Outro"}],
     "inspection_areas": ["Operação", "Adm", "Pátio"],
     "contact_channels": ["E-mail", "Telefone", "WhatsApp", "Reunião", "Visita", "Outro"],
     "document_types": ["Procedimento", "Instrução de trabalho", "Licença", "Certificado", "Registro", "Laudo", "Outro"],
     "defect_opening_status": ["aberto", "em análise", "devolvido à fábrica"],
     "defect_closing_status": ["pendente", "baixado", "recusado"],
     "frequencies": ["Diária", "Semanal", "Mensal", "Último dia do mês"]
   }', 'Listas de opções'),
  ('indicators', '{"weekly_attention_below_percent": 80, "carrier_aging_buckets": [30, 60]}', 'Parâmetros de indicadores'),
  ('presentation_template', '{"slides": ["capa","resumo","seguranca","evidencias_seguranca","qualidade","evidencias_qualidade","canhotos","evidencias_canhotos","plano_acao","proximos_passos"]}',
   'Modelo padrão de apresentação'),
  ('uploads', '{"max_image_mb": 15, "max_document_mb": 25}', 'Limites de upload')
on conflict (key) do nothing;
