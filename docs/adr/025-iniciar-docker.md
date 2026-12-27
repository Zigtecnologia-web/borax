# 025 · Inicialização pelo Docker Monitor

A segunda fase amplia a ADR 012. Aceite em duas etapas.

1. Na desconexão, oferecer início apenas para o perfil existente do Colima ou o Docker Desktop identificados pelo contexto e socket local conhecidos. Revalidar o destino em Rust antes de iniciar. Preservar a tentativa manual para ambientes desconhecidos.
2. Quando conectado, iniciar por escolha individual um container criado ou parado. Revalidar ID completo, estado e destino. Bloquear duplicação, mostrar andamento, recuperar a lista e informar falhas. Dados anteriores ficam apenas para consulta.

O comando docker_start recebe uma ação tipada e o contexto exibido. O Rust resolve o executável e fixa o socket das operações Docker. Nenhum caminho ou argumento livre vem da interface. Usamos as CLIs instaladas, sem mudar preferências, criar perfis ou iniciar projetos Compose em lote. As políticas de reinício do próprio Docker continuam valendo.
