import 'server-only';

export type GuideLink = { label: string; href: string; tab?: string };
export type GuideTopic = {
  title: string;
  description: string;
  steps?: string[];
  keywords?: string[];
  links?: GuideLink[];
};
export type GuideChapter = { id: string; title: string; topics: GuideTopic[] };

const panel = (tab: string, label: string): GuideLink => ({ tab, label, href: `/organizar?tab=${tab}` });

export const guestGuide: GuideChapter[] = [
  {
    id: 'convidados',
    title: 'Convite, presença e chegada',
    topics: [
      {
        title: 'Confirma a presença',
        keywords: ['RSVP'],
        description: 'Se recebeste um convite pessoal, abre esse link. Num convite de casal, cada pessoa confirma ou indica que não pode ir. No portal geral, abre Presença e mesa, escreve o nome com ou sem acentos e escolhe o resultado certo.',
        steps: [
          'Se recebeste um link pessoal e o teu nome não aparece na pesquisa geral, volta ao convite que recebeste.',
          'À chegada, apresenta-te à Receção para registar a entrada. No convite pessoal, a mesa e o lugar aparecem depois desse registo, no dia do evento.',
        ],
        links: [{ label: 'Presença e mesa', href: '?tab=seating#portal-content-anchor' }],
      },
      {
        title: 'Consulta o programa e o local',
        description: 'Em Programa, vê os horários publicados e acompanha o momento atual quando a organização o assinalar. Em Local e traje, consulta a morada e as orientações da organização. O programa e o cardápio ficam visíveis à hora de início indicada no convite.',
        links: [{ label: 'Programa', href: '?tab=schedule' }, { label: 'Local e traje', href: '?tab=info' }],
      },
    ],
  },
  {
    id: 'participar',
    title: 'Participar durante a festa',
    topics: [
      {
        title: 'Pede à mesa e sugere uma música',
        description: 'Consulta os pratos e bebidas em Cardápio e bar. Para fazer um pedido, informa a equipa de serviço e indica a tua mesa. Em Músicas, podes sugerir uma faixa para a playlist do evento.',
        links: [{ label: 'Cardápio e bar', href: '?tab=menu' }, { label: 'Músicas', href: '?tab=music' }],
      },
      {
        title: 'Partilha fotografias e mensagens',
        description: 'Abre Galeria de fotos para enviar imagens ou ver as publicadas. No Mural, escreve uma mensagem e junta uma foto, se quiseres. O conteúdo fica visível após aprovação da organização.',
        links: [{ label: 'Galeria de fotos', href: '?tab=gallery' }, { label: 'Mural', href: '/mural' }],
      },
      {
        title: 'Vota, joga e envia palavras',
        description: 'Segue o QR que aparece no projetor quando a atividade começar. A organização indica se o voto é por mesa ou individual, ou se abriu o Quiz Live ou a Nuvem de Palavras.',
        steps: [
          'Numa votação por mesas, escolham uma resposta em conjunto. Uma pessoa abre a votação e usa o código ou link privado entregue à mesa.',
          'Para votar individualmente, abre o teu convite pessoal e escolhe Votação ao vivo. Num convite de casal, responde pela pessoa certa.',
          'No Quiz Live, usa o QR ou a página do quiz, indica o PIN do jogo e escolhe um nome de jogador. Responde no telemóvel dentro do tempo.',
          'Na Nuvem de Palavras, usa o QR da nuvem para enviar uma palavra ou frase curta. A organização aprova as contribuições antes de aparecerem no ecrã.',
        ],
        links: [
          { label: 'Votação por mesas', href: '/votar' },
          { label: 'Quiz Live', href: '/join' },
          { label: 'Nuvem de Palavras', href: '/join?tab=wordcloud' },
        ],
      },
      {
        title: 'Quando a tua mesa for chamada',
        description: 'Na Mesa no Ar, o projetor destaca o nome da mesa e pode mostrar uma pergunta. O MC convida a mesa a responder. Podes participar sem telemóvel.',
      },
    ],
  },
];

export const staffGuide: GuideChapter[] = [
  {
    id: 'equipa',
    title: 'Equipa e configuração',
    topics: [
      {
        title: 'Cria o acesso de um colaborador',
        description: 'Em Equipa e acessos, o administrador pode usar Adicionar membro para definir nome, email, senha inicial, função e acessos adicionais. Usa Convidar colaborador para associar uma conta existente à equipa.',
        steps: [
          'Se entraste pelo PIN do evento, usa o botão de entrada com a conta de administrador que aparece no formulário de cadastro.',
          'O colaborador entra com o email e a senha inicial. Para trocar a senha, abre Minha conta no painel do evento.',
          'Se alguém não vê uma secção, confirma se entrou com a conta certa e revê a função e os acessos adicionais.',
        ],
        links: [panel('team', 'Equipa e acessos'), panel('account', 'Minha conta')],
      },
      {
        title: 'Organiza as tarefas e personaliza o convite',
        description: 'Usa Comissão para distribuir responsabilidades e acompanhar tarefas. Em Configurações, atualiza nome, data, local e detalhes do evento. Em Aparência, escolhe o tema do convite.',
        links: [panel('committee', 'Comissão'), panel('settings', 'Configurações'), panel('templates', 'Aparência')],
      },
    ],
  },
  {
    id: 'rececao',
    title: 'Convidados, mesas e receção',
    topics: [
      {
        title: 'Gere a lista e os convites pessoais',
        description: 'Em Convidados, adiciona ou importa a lista, pesquisa por nome e filtra por mesa ou estado. Em Convites digitais, seleciona uma pessoa ou um casal e copia o link. Cada pessoa responde no respetivo convite.',
        links: [panel('guests', 'Convidados'), panel('invitations', 'Convites digitais')],
      },
      {
        title: 'Atribui lugares e regista a entrada',
        keywords: ['check-in', 'checkin', 'protocolo'],
        description: 'Em Mesas e lugares, configura a capacidade e seleciona um convidado e o lugar de destino. Se o lugar estiver ocupado, confere a troca proposta. No dia da festa, procura pelo nome em Receção e escolhe Registar entrada depois de confirmar a pessoa.',
        links: [panel('tables', 'Mesas e lugares'), panel('reception', 'Receção')],
      },
      {
        title: 'Elimina ou restaura um convidado',
        description: 'A conta criadora pode eliminar um convidado. A primeira eliminação liberta o lugar, mantém o nome pesquisável com o estado Eliminado e move o registo para o fim da lista. Usa Restaurar para escolher um lugar ou confirma Eliminar definitivamente para apagar o registo.',
        links: [panel('guests', 'Convidados')],
      },
    ],
  },
  {
    id: 'servico',
    title: 'Cardápio, pedidos e playlist',
    topics: [
      {
        title: 'Configura o cardápio',
        description: 'Usa Adicionar secção para organizar comidas e bebidas, como Cocktails. Ao adicionar um item, escolhe a secção, define o stock e verifica se está disponível no cardápio dos convidados.',
        links: [panel('menu', 'Cardápio e bar')],
      },
      {
        title: 'Regista e acompanha os pedidos',
        description: 'Em Pedidos, escolhe a mesa, o item, a quantidade e, se aplicável, o convidado. Podes acrescentar uma nota. Atualiza o estado à medida que o pedido passa de Pendente para Em preparação e Entregue. A lista atualiza em tempo real.',
        steps: ['No dispositivo que acompanha as comandas, escolhe Ativar som dos pedidos para ouvir um toque quando entrar um novo pedido.'],
        links: [panel('orders', 'Pedidos')],
      },
      {
        title: 'Organiza as músicas',
        description: 'Em Playlist, gere as sugestões dos convidados, acrescenta faixas e organiza a ordem. Usa os controlos de reprodução do painel quando for altura de tocar uma música.',
        links: [panel('playlist', 'Playlist')],
      },
    ],
  },
  {
    id: 'programa',
    title: 'Programa, MC e roteiro de palco',
    topics: [
      {
        title: 'Escreve e publica o programa',
        description: 'Em Programa, adiciona os momentos pela ordem prevista. Podes guardar um rascunho e retomar mais tarde. Escolhe Publicar no convite para preparar o alinhamento. O MC pode consultá-lo e os convidados passam a vê-lo à hora de início indicada no convite.',
        links: [panel('program', 'Programa')],
      },
      {
        title: 'Prepara o MC e lança cada momento',
        keywords: ['mestre de cerimónias', 'mestre de cerimônias'],
        description: 'Em Área do MC, consulta o programa e guarda as instruções e brincadeiras para a pessoa que apresenta. No Estúdio Live, abre Roteiro de palco para acompanhar os momentos publicados e associar uma cena, uma votação ou uma sequência de slides.',
        steps: [
          'Seleciona Preparar no próximo momento. Se houver conteúdo associado, usa Ver prévia para o rever.',
          'Quando o MC der o sinal, escolhe Enviar para o ar ou Definir como atual. O avanço entre momentos é feito pelo operador.',
        ],
        links: [panel('mc', 'Área do MC'), panel('studio', 'Estúdio Live')],
      },
    ],
  },
  {
    id: 'estudio',
    title: 'Projetor e Estúdio Live',
    topics: [
      {
        title: 'Liga o projetor e confirma o sinal',
        keywords: ['projector', 'monitor', 'televisão'],
        description: 'Abre Estúdio Live no dispositivo do operador. Usa Abrir projetor ou copia o link para o computador ligado ao projetor. Nesse computador, entra em ecrã inteiro e escolhe Ativar efeitos sonoros se a sala for usar o áudio.',
        steps: [
          'Usa Preparar para rever a cena no monitor Em preparação. Quando estiver pronta, escolhe Enviar para o ar. O botão CUT de cada cena muda o projetor imediatamente.',
          'Confirma o que está no ar no monitor do Estúdio e no próprio projetor. Para avisos pontuais, usa Avisos & Som. Reserva o modo de emergência para instruções urgentes.',
        ],
        links: [panel('studio', 'Abrir Estúdio Live')],
      },
      {
        title: 'Escolhe as cenas certas para cada momento',
        description: 'O Estúdio inclui boas-vindas, contagem decrescente, chegadas, programa e galeria. As cenas de gala incluem entrada solene, brinde, fotografia de grupo, pausa para o serviço, hora dos presentes, saída para ver os fogos e regresso ao salão.',
        steps: [
          'Ativa o roteiro automático para lançar as cenas associadas à hora de Maputo. Usa o avanço manual nos momentos que dependem do sinal do MC.',
          'Para testar antes do evento, abre a aba Ensaio no Estúdio Live e escolhe Ensaiar no projetor. Podes começar pela hora atual de Maputo, pelo primeiro momento ou por outra hora. Escolhe Tempo real para testar o ritmo do evento e termina o ensaio para regressar ao direto.',
          'Antes do evento, abre o projetor com internet para carregar o roteiro e as imagens. Mantém a janela aberta para continuar as mudanças programadas se a ligação cair.',
        ],
      },
      {
        title: 'Prepara cenas na biblioteca',
        description: 'Em Estúdio Live → Cenas Criativas → Cena Personalizável, dá um nome à cena e usa Guardar rascunho. Podes reabrir um rascunho pela biblioteca ou usar Duplicar cena. Confere a prévia 16:9 e escolhe Enviar para o ar quando for o momento.',
        steps: [
          'Para ligar a cena a um momento, escolhe-a no grupo Biblioteca de cenas dentro do Roteiro de palco. Prepara o momento e lança-o quando o MC der o sinal.',
          'Se fizeres um corte cedo demais, usa Voltar à cena anterior no monitor No ar.',
        ],
      },
      {
        title: 'Mostra um vídeo guardado no computador',
        description: 'Abre o projetor uma vez no computador ligado ao ecrã da sala, move a janela para lá e carrega em F. Em Estúdio Live → Vídeo local, adiciona os ficheiros e usa Enviar playlist para o ar. A playlist passa na mesma janela das cenas. Se o navegador pedir, carrega em Reproduzir com som na janela do projetor.',
        steps: ['A playlist é reproduzida no navegador, sem upload. Mantém aberta a janela do projetor durante uma falha de internet. No fim da fila, o ecrã volta à última cena recebida e sincroniza quando a ligação regressar.'],
      },
      {
        title: 'Projeta a sequência do formando',
        description: 'Em Slides, adiciona as fotografias, escolhe molduras individuais ou com várias imagens e aplica transições. Podes preparar a sequência só com fotos. Guarda o rascunho, verifica a prévia e escolhe Enviar sequência para o ar.',
      },
      {
        title: 'Usa a Câmara Live e a Mesa no Ar',
        keywords: ['câmera', 'vídeo', 'legenda', 'lower third'],
        description: 'Em Câmara Live, abre a câmara, confirma o enquadramento na prévia e só então envia a imagem para o ar. Escreve o nome e, se quiseres, uma descrição. Escolhe Mostrar por 10 segundos para pôr a identificação no projetor.',
        steps: [
          'Para chamar uma mesa, abre Mesa no Ar, seleciona-a, escolhe uma pergunta opcional e usa Enviar mesa para o ar.',
          'Quando alguém quiser responder, escolhe Abrir Câmara Live. A mesa vem preenchida na descrição. Escreve o nome de quem vai falar e lança a identificação.',
          'Retira a Câmara Live do ar para voltar à mesa. Usa Encerrar Mesa no Ar para regressar à cena anterior.',
        ],
      },
    ],
  },
  {
    id: 'interacoes',
    title: 'Votações, quiz e nuvem',
    topics: [
      {
        title: 'Abre e encerra uma votação',
        description: 'Em Estúdio Live → Votações, escreve a pergunta e as opções. Escolhe Por mesas ou Individual e guarda o rascunho. Usa Enviar para o ecrã para mostrar a pergunta e Abrir votação para receber respostas.',
        steps: [
          'Em Por mesas, entrega um código ou link privado a um porta-voz de cada mesa. O QR do projetor abre a página de voto. Também podes registar o voto de uma mesa no painel.',
          'Em Individual, cada pessoa vota pelo seu convite pessoal. Usa Encerrar votação e depois Publicar resultados.',
          'Usa Editar ou Eliminar no menu da votação. Se a edição afetar respostas já recebidas, lê a indicação do painel antes de confirmar.',
        ],
        links: [panel('studio', 'Estúdio Live')],
      },
      {
        title: 'Conduz o Quiz Live',
        description: 'Em Quiz Live, prepara as perguntas e abre uma sala. O projetor mostra o PIN e o QR. Espera que os jogadores entrem, lança cada pergunta, revela a resposta e mostra o pódio quando terminar.',
      },
      {
        title: 'Lança a Nuvem de Palavras',
        description: 'Em Nuvem de Palavras, lança a cena e mostra o QR aos convidados. Revê as frases recebidas e aprova as que queres mostrar. Os convidados podem usar o telemóvel sem instalar uma aplicação.',
      },
    ],
  },
  {
    id: 'moderacao',
    title: 'Galeria, mural e projeção',
    topics: [
      {
        title: 'Revê as contribuições antes de publicar',
        description: 'Em Galeria e mural, revê fotografias e mensagens pendentes. Usa Publicar no convite para aprovar o que pode ficar visível. Se precisares de retirar conteúdo, podes eliminar um item ou uma seleção, com confirmação.',
        links: [panel('moderation', 'Galeria e mural')],
      },
      {
        title: 'Mostra uma foto ou uma mensagem no projetor',
        description: 'Num item aprovado, usa Enviar à fila do ecrã. Em Estúdio Live → Projeção, seleciona Preparar, confirma a prévia e escolhe Projetar para o tempo indicado. Voltar à cena encerra a projeção.',
        links: [panel('studio', 'Estúdio Live')],
      },
    ],
  },
  {
    id: 'ajuda',
    title: 'Resolver problemas na sala',
    topics: [
      {
        title: 'O som ou a imagem não chegam à sala',
        description: 'Ativa os efeitos sonoros no navegador do projetor e confirma a saída de áudio do computador. Para a Câmara Live, abre o link gerado por Abrir projetor e verifica se o operador autorizou a câmara no navegador. O monitor do Estúdio indica se o projetor está ligado.',
      },
      {
        title: 'A informação ainda não atualizou',
        description: 'Verifica a ligação do dispositivo à internet. Espera uns segundos para a sincronização e, se necessário, recarrega a página. Se uma votação aparece no projetor mas ainda não recebe votos, confirma que está aberta no Estúdio.',
      },
      {
        title: 'Uma opção de gestão não aparece',
        description: 'Confirma que entraste com a conta atribuída ao evento. Pede ao administrador para confirmar a função, os acessos adicionais e se a conta continua ativa na equipa.',
      },
    ],
  },
];
