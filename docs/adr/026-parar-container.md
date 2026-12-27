# 026 · Parada individual no Docker Monitor

O comando docker_action substitui docker_start da ADR 025. Uma enumeração distingue iniciar o ambiente, iniciar um container e parar um container. Todas as ações compartilham a trava e a revalidação do contexto e do socket.

Aceite da parada. Oferecer Parar apenas para containers em execução na consulta atual. Conferir o ID completo e o estado antes de chamar docker container stop com um único ID e o prazo de desligamento configurado no Docker. Exibir progresso, bloquear duplicação e atualizar a lista também em caso de erro. Preservar o serviço Docker e os demais containers.
