<!DOCTYPE html>
<html lang="pt-br">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Painel da Escola - SME Santa Branca</title>
    <link rel="stylesheet" href="style.css?v=7">
    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
    <style>
        .layout-escola { display: flex; gap: 20px; align-items: flex-start; }
        .coluna-principal { flex: 1; min-width: 0; }
        .coluna-alertas { width: 300px; position: sticky; top: 20px; }
        .card-alertas { background: #fff; border-radius: 15px; box-shadow: 0 4px 15px rgba(0,0,0,0.1); overflow: hidden; }
        .card-alertas h3 { background: #2d3748; color: white; padding: 15px; font-size: 16px; margin: 0; text-align: center; }
        .lista-alertas { max-height: 400px; overflow-y: auto; padding: 10px; }
        .item-alerta { display: flex; justify-content: space-between; padding: 10px; margin-bottom: 8px; border-radius: 8px; font-weight: 600; font-size: 14px; }
        .alerta-15 { background: #fed7d7; color: #9b2c2c; border-left: 4px solid #f56565; }
        .alerta-10 { background: #feebc8; color: #9c4221; border-left: 4px solid #ed8936; }
        .alerta-vazio { text-align: center; color: #718096; font-size: 13px; padding: 20px 0; }
        summary::-webkit-details-marker { display: none; }
        .ev-item { padding: 8px 12px; border-bottom: 1px solid #edf2f7; }
        .ev-item:last-child { border-bottom: none; }
        .ev-nome { font-size: 13px; font-weight: 600; color: #2d3748; line-height: 1.25; }
        .ev-tel { font-size: 12px; }
        .secao { font-size: 16px; color: #4a5568; margin: 25px 0 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .dia-container { background: #f7fafc; padding: 10px; border-radius: 8px; margin-bottom: 10px; border: 1px solid #e2e8f0; display: grid; grid-template-columns: 150px 72px 72px 72px auto; justify-content: start; gap: 8px; align-items: end; }
        .dia-container label { font-size: 11px; margin: 0 0 3px; }
        .btn-remover-dia { background: #f56565; color: white; border: none; padding: 10px 12px; border-radius: 6px; cursor: pointer; }
        .linha-gerar { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; background: #ebf4ff; padding: 10px; border-radius: 8px; margin-bottom: 10px; }
        .linha-gerar > div { flex: 1; min-width: 90px; }
        .linha-gerar label { font-size: 11px; margin: 0 0 3px; }
        .semana-linha { display: grid; grid-template-columns: 100px 72px 72px 72px; justify-content: start; gap: 8px; margin-bottom: 6px; align-items: center; font-size: 14px; }
        /* Destaque: eventuais com 10 dias ou mais (faixa no topo) */
        .card-destaque { margin-bottom: 20px; border: 1px solid #f3d5c4; box-shadow: 0 4px 14px rgba(0,0,0,.08); }
        .card-destaque h3 { background: #fdf0e8; color: #9c5a3c; border-bottom: 1px solid #f3d5c4; font-size: 18px; padding: 14px; }
        .card-destaque .lista-alertas { max-height: 230px; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; padding: 12px; }
        .card-destaque .item-alerta { margin-bottom: 0; font-size: 15px; }
        .card-destaque .alerta-vazio { grid-column: 1 / -1; }
        .semana-linha input, .dia-container input[type=number] { width: 72px; padding: 5px 8px !important; text-align: center; }
        .semana-linha input::placeholder { font-size: 11px; }
        /* Formulário compacto */
        .grid-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0 12px; }
        .linha-sub { display: grid; grid-template-columns: minmax(190px, 1fr) 2fr; gap: 0 12px; align-items: start; }
        #formRegistro .form-group { margin-bottom: 8px; }
        #formRegistro label { font-size: 13px; margin-bottom: 3px; }
        #formRegistro input, #formRegistro select { padding: 8px 10px; font-size: 14px; }
        #formRegistro .secao { margin: 12px 0 8px; font-size: 15px; }
        @media (max-width: 900px) { .linha-sub { grid-template-columns: 1fr; } }
        @media (max-width: 900px) { .layout-escola { flex-direction: column; } .coluna-alertas { width: 100%; position: static; } .grid2 { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .dia-container { grid-template-columns: 1fr 1fr; } .semana-linha input, .dia-container input[type=number] { width: 100%; } }
    </style>
</head>
<body class="dashboard-body">
    <header class="main-header">
        <div class="header-content">
            <div class="header-logo">
                <img src="Santa Branca Logo.png" alt="Logo" onerror="this.style.display='none'">
                <div>
                    <h1>Painel da Escola</h1>
                    <p id="escolaNome">Carregando...</p>
                </div>
            </div>
            <div class="user-info">
                <button class="btn-secondary" onclick="location.href='relatorio.html'">📄 Relatórios</button>
                <button class="btn-secondary" onclick="alterarSenha()">🔑 Alterar senha</button>
                <button class="btn-logout" onclick="fazerLogout()">Sair</button>
            </div>
        </div>
    </header>

    <div class="container">
        <div class="card-alertas card-destaque">
            <h3>⚠️ Eventuais com 10 dias ou mais trabalhados</h3>
            <div class="lista-alertas" id="listaAlertas"><p class="alerta-vazio">Carregando...</p></div>
        </div>

        <div class="layout-escola">

            <!-- COLUNA ESQUERDA -->
            <div class="coluna-alertas">
                <div class="card-alertas">
                    <h3>📞 Lista de Eventuais <span id="contaEventuais" style="font-weight:normal;font-size:13px;opacity:.8;"></span></h3>
                    <div style="padding: 10px;">
                        <select id="listaCategoria">
                            <option value="">Selecione a categoria para ver a lista...</option>
                            <option>PEB I</option><option>PEB II</option><option>PEB III</option>
                        </select>
                    </div>
                    <div id="areaListaEventuais" style="display:none;">
                        <div style="padding: 0 10px;"><input type="text" id="buscaEventual" placeholder="🔍 Buscar nome..."></div>
                        <small style="display:block;padding:8px 12px 0;color:#718096;font-size:11px;">Chame seguindo a ordem de classificação (1º, 2º...). 🚫 = bloqueado (15 dias).</small>
                        <div class="lista-alertas" id="listaEventuais" style="max-height:340px;padding:6px 0 0;"></div>
                    </div>
                </div>
            </div>

            <!-- COLUNA DIREITA -->
            <div class="coluna-principal">
                <div class="card">
                    <h2>📝 Registrar Ausência e Substituição</h2>
                    <div style="background:#fffaf0;border:1px solid #f6ad55;border-left:5px solid #ed8936;border-radius:8px;padding:12px 14px;margin-bottom:15px;color:#7b341e;font-size:14px;">
                        ⏰ <b>Atenção ao prazo:</b> o registro da ausência e da substituição deve ser feito em até <b>5 dias úteis</b> após a ocorrência.
                    </div>
                    <form id="formRegistro">
                        <div id="avisoEdicao" style="display:none;background:#fefcbf;border:1px solid #ecc94b;border-radius:8px;padding:12px;margin-bottom:15px;">
                            ✏️ <b>Editando um registro.</b> Confira os dados e salve; o registro anterior fica guardado no histórico.
                            <button type="button" class="btn-secondary" id="btnCancelarEdicao" style="margin-left:10px;padding:6px 12px;">Cancelar edição</button>
                        </div>

                        <h3 class="secao" style="margin-top:15px">1. Dados da Ausência</h3>
                        <div class="grid-form">
                            <div class="form-group">
                                <label>Tipo de Ausência:</label>
                                <select id="ausenciaTipo">
                                    <option value="professor">Professor Específico</option>
                                    <option value="sem_professor">Turma sem Professor</option>
                                </select>
                            </div>
                            <div class="form-group" id="divProfTitular">
                                <label>Professor Ausente:</label>
                                <select id="profTitular" required><option value="">Carregando...</option></select>
                            </div>
                            <div class="form-group">
                                <label>Categoria:</label>
                                <select id="ausenciaCategoria" required>
                                    <option value="PEB I">PEB I</option><option value="PEB II">PEB II</option><option value="PEB III">PEB III</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>Disciplina:</label>
                                <select id="ausenciaDisciplina" required><option value="">Carregando...</option></select>
                            </div>
                        </div>
                        <div class="grid-form">
                            <div class="form-group">
                                <label>Data inicial:</label>
                                <input type="date" id="ausenciaIni" required>
                            </div>
                            <div class="form-group">
                                <label title="Se a ausência for de 1 dia, use a mesma data da inicial">Data final:</label>
                                <input type="date" id="ausenciaFim" required>
                            </div>
                            <div class="form-group">
                                <label>Motivo:</label>
                                <select id="ausenciaMotivo" required><option value="">Carregando...</option></select>
                            </div>
                            <input type="number" id="ausenciaQtdAulas" min="1" hidden>
                            <div class="form-group">
                                <label>Houve substituto?</label>
                                <select id="houveSubstituto">
                                    <option value="sim">Sim</option>
                                    <option value="nao">Não</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group" id="divJustificativa" style="display:none">
                            <label>Por que não houve substituto?</label>
                            <textarea id="justificativa" rows="2" style="width:100%;padding:10px;border:2px solid #e2e8f0;border-radius:8px;font:inherit"></textarea>
                        </div>

                        <div id="blocoSubstituto">
                            <h3 class="secao">2. Dados do Substituto</h3>
                            <div class="linha-sub">
                            <div class="form-group">
                                <label>Tipo de Substituto:</label>
                                <select id="tipoSubstituto">
                                    <option value="eventual">Professor Eventual</option>
                                    <option value="efetivo">Professor Efetivo</option>
                                    <option value="contratado">Professor Contratado</option>
                                    <option value="gestor|Diretor Administrativo">Gestor (Administrativo)</option>
                                    <option value="gestor|Vice Diretor">Gestor (Vice Diretor)</option>
                                    <option value="gestor|Diretor Pedagógico">Gestor (Pedagógico)</option>
                                    <option value="gestor|Mediador">Gestor (Mediador)</option>
                                    <option value="gestor|Outro">Gestor (Outro)</option>
                                </select>
                            </div>

                            <div id="areaEventual">
                                <div class="grid2">
                                    <div class="form-group">
                                        <label>Categoria:</label>
                                        <select id="eventualCategoria"><option>PEB I</option><option>PEB II</option><option>PEB III</option></select>
                                    </div>
                                    <div class="form-group">
                                        <label>Nome do eventual:</label>
                                        <select id="profEventual"><option value="">Carregando...</option></select>
                                    </div>
                                </div>
                            </div>

                            <div id="areaOutros" style="display:none">
                                <div class="form-group">
                                    <label id="rotuloOutros">Nome:</label>
                                    <select id="profOutros"><option value="">Selecione...</option></select>
                                </div>
                            </div>
                            </div>
                            <small style="color:#718096;display:block;margin:-2px 0 6px;">Para eventuais, os dias já trabalhados e as aulas no dia consideram a data inicial da ausência.</small>

                            <h3 class="secao">3. Dias e Aulas Dadas</h3>
                            <p style="font-size:13px;color:#4a5568;margin-bottom:8px;">Informe as aulas que o professor substituído dá em cada dia da semana (deixe em branco os dias sem aula). O sistema cria os dias dentro do período da ausência.</p>
                            <div id="gradeSemana"></div>
                            <button type="button" class="btn-secondary" id="btnGerarDias" style="margin:8px 0 14px">📅 Gerar dias conforme a semana</button>
                            <div id="listaDias"></div>
                            <button type="button" class="btn-secondary" id="btnAddDia">+ Adicionar Dia</button>
                            <small style="display:block;color:#718096;margin-top:8px;">Em cada dia, preencha as aulas só nos períodos em que o professor atuou (máximo de 10 aulas por dia).</small>
                        </div>

                        <br>
                        <button type="submit" class="btn-primary" style="width:100%;font-size:18px;padding:15px;">✅ Salvar Registro Completo</button>
                    </form>
                </div>

                <div class="card">
                    <h2>🗂 Meus Registros Recentes</h2>
                    <small style="color:#718096;display:block;margin-bottom:10px;">Mostra os 40 mais recentes. Você pode editar ou excluir enquanto o registro não for conferido. Depois de conferido (🔒), somente o administrador pode alterar.</small>
                    <div class="table-container"><table class="data-table" id="tabelaRegistros">
                        <thead><tr><th>Período</th><th>Prof. ausente</th><th>Motivo</th><th>Substituto</th><th>Aulas</th><th>Situação</th><th></th></tr></thead>
                        <tbody></tbody>
                    </table></div>
                </div>
            </div>
        </div>
    </div>

    <script src="supabase-client.js?v=7"></script>
    <script src="auth.js?v=7"></script>
    <script src="escola.js?v=9"></script>
</body>
</html>
