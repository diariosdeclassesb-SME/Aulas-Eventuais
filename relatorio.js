// relatorio.js
let userPerfil = null;

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;

    userPerfil = await obterPerfil(user.id);
    
    // Configura o botão voltar para a tela correta
    const btnVoltar = document.getElementById('btnVoltar');
    if (userPerfil.tipo === 'admin') {
        btnVoltar.onclick = () => window.location.href = 'dashboard-admin.html';
        document.getElementById('divEscola').style.display = 'block'; // Admin vê filtro de escola
    } else {
        btnVoltar.onclick = () => window.location.href = 'dashboard-escola.html';
    }

    await carregarFiltros();
});

async function carregarFiltros() {
    // 1. Carregar Escolas (se admin)
    if (userPerfil.tipo === 'admin') {
        const { data: escolas } = await window.supabase.from('escolas').select('*').order('nome');
        const selectEscola = document.getElementById('filtroEscola');
        escolas.forEach(e => {
            selectEscola.innerHTML += `<option value="${e.id}">${e.nome}</option>`;
        });
    }

    // 2. Carregar Professores Eventuais
    // Se for escola, só carrega os eventuais vinculados a ela
    let query = window.supabase.from('professores').select('*').eq('tipo_vinculo', 'eventual').order('nome');
    
    const { data: eventuais } = await query;
    
    const selectProf = document.getElementById('filtroProfessor');
    selectProf.innerHTML = '<option value="">Selecione o Professor...</option>';
    
    if (eventuais) {
        eventuais.forEach(p => {
            selectProf.innerHTML += `<option value="${p.id}">${p.nome}</option>`;
        });
    }
}

document.getElementById('btnGerarPDF').addEventListener('click', async () => {
    const profId = document.getElementById('filtroProfessor').value;
    if (!profId) return mostrarToast('Selecione um professor.', 'warning');

    const btn = document.getElementById('btnGerarPDF');
    btn.disabled = true;
    btn.textContent = 'Buscando dados...';

    try {
        const escolaId = document.getElementById('filtroEscola').value;
        const dataIni = document.getElementById('dataInicio').value;
        const dataFim = document.getElementById('dataFim').value;

        // Query Base: Busca as substituições do professor, juntando com os dias
        let query = window.supabase
            .from('substituicoes')
            .select(`
                id,
                escola_id,
                escolas (nome),
                ausencias (motivo, professores:professor_titular_id(nome), disciplinas(nome)),
                substituicoes_dias (data, qtd_aulas, periodo)
            `)
            .eq('professor_substituto_id', profId)
            .eq('tipo_substituto', 'eventual');

        // Filtros opcionais
        if (escolaId) query = query.eq('escola_id', escolaId);
        
        // O filtro de data precisa ser feito nos "dias", então buscamos tudo e filtramos no JS para facilitar
        const { data, error } = await query;

        if (error) throw error;

        // Achatar os dados para a tabela
        let linhas = [];
        data.forEach(sub => {
            sub.substituicoes_dias.forEach(dia => {
                // Aplica filtro de data manual
                if (dataIni && dia.data < dataIni) return;
                if (dataFim && dia.data > dataFim) return;

                linhas.push({
                    data: dia.data,
                    escola: sub.escolas.nome,
                    profAusente: sub.ausencias.sem_professor ? 'Sem Professor' : (sub.ausencias.professores?.nome || 'N/A'),
                    disciplina: sub.ausencias.disciplinas?.nome || 'N/A',
                    periodo: dia.periodo,
                    aulas: dia.qtd_aulas
                });
            });
        });

        // Ordena por data
        linhas.sort((a, b) => new Date(a.data) - new Date(b.data));

        if (linhas.length === 0) {
            throw new Error('Nenhum registro encontrado para este filtro.');
        }

        // Pega o nome do professor
        const profNome = document.getElementById('filtroProfessor').options[document.getElementById('filtroProfessor').selectedIndex].text;

        // Preenche a prévia na tela
        exibirPreview(linhas);

        // Gera o PDF
        gerarPDF(profNome, linhas);

    } catch (error) {
        console.error(error);
        mostrarToast(error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '🖨️ Gerar Relatório em PDF';
    }
});

function exibirPreview(linhas) {
    const tbody = document.querySelector('#tabelaPreview tbody');
    tbody.innerHTML = linhas.map(l => `
        <tr>
            <td>${formatarDataBR(l.data)}</td>
            <td>${l.escola}</td>
            <td>${l.profAusente}</td>
            <td>${l.disciplina}</td>
            <td>${l.periodo}</td>
            <td>${l.aulas}</td>
        </tr>
    `).join('');

    const totalAulas = linhas.reduce((acc, curr) => acc + curr.aulas, 0);
    const diasUnicos = [...new Set(linhas.map(l => l.data))].length;

    document.getElementById('totalAulasPreview').textContent = totalAulas;
    document.getElementById('totalDiasPreview').textContent = diasUnicos;
    document.getElementById('divPreview').style.display = 'block';
}

function gerarPDF(nomeProfessor, linhas) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    // 1. CABEÇALHO DO PDF
    // Adiciona o texto
    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text("PREFEITURA DE SANTA BRANCA", 105, 20, { align: "center" });
    
    doc.setFontSize(14);
    doc.setFont("helvetica", "normal");
    doc.text("Secretaria Municipal de Educação", 105, 28, { align: "center" });
    
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("RELATÓRIO DE AULAS EVENTUAIS", 105, 40, { align: "center" });

    // Informações do Professor
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.text(`Professor Eventual: ${nomeProfessor}`, 14, 55);
    doc.text(`Data de Emissão: ${new Date().toLocaleDateString('pt-BR')}`, 14, 62);
    
    // 2. TABELA
    const tableBody = linhas.map(l => [
        formatarDataBR(l.data),
        l.escola,
        l.profAusente,
        l.disciplina,
        l.periodo,
        l.aulas
    ]);

    // Totais
    const totalAulas = linhas.reduce((acc, curr) => acc + curr.aulas, 0);
    const diasUnicos = [...new Set(linhas.map(l => l.data))].length;

    doc.autoTable({
        startY: 70,
        head: [['Data', 'Escola', 'Prof. Substituído', 'Disciplina', 'Período', 'Aulas']],
        body: tableBody,
        theme: 'grid',
        headStyles: { fillColor: [102, 126, 234] }, // Cor azul do sistema
        styles: { fontSize: 9 },
        columnStyles: {
            0: { cellWidth: 25 },
            1: { cellWidth: 55 },
            2: { cellWidth: 45 },
            3: { cellWidth: 30 },
            4: { cellWidth: 20 },
            5: { cellWidth: 15 }
        }
    });

    // 3. RODAPÉ / TOTAIS
    let finalY = doc.lastAutoTable.finalY + 15;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(`Total de Aulas Dadas: ${totalAulas}`, 14, finalY);
    doc.text(`Total de Dias Trabalhados: ${diasUnicos}`, 14, finalY + 7);

    // Salva o arquivo
    doc.save(`Relatorio_${nomeProfessor.replace(/\s+/g, '_')}.pdf`);
    mostrarToast('PDF gerado com sucesso!', 'success');
}

function formatarDataBR(dataStr) {
    if (!dataStr) return '-';
    const [ano, mes, dia] = dataStr.split('-');
    return `${dia}/${mes}/${ano}`;
}