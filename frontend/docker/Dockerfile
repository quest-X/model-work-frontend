FROM node:22-bookworm

ENV VITE_OPENSIGHT_DEMO=0

RUN apt-get update && apt-get -y install git && rm -rf /var/lib/apt/lists/*

COPY ./ /make-sense

RUN cd /make-sense && \
  ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci

WORKDIR /make-sense

ENTRYPOINT ["npm", "run", "dev"]
