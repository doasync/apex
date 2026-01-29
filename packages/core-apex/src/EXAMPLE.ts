const define = {
  event: (payload?: any): any => {},
  eventCallable: (payload?: any): any => {},
  store: <T>(defult: T): any => {},
  storeWritable: <T>(defult: T): any => {},
  effect: (payload?: any): any => {},
  effectCallable: (payload?: any): any => {},
  mode: (config: any): any => {},
  feature: (config: any): any => {},
  group: (shape: any): any => {},
};

const action = (object: {}) => {};
const workflow = (object: {}) => {};
const model = (object: {}) => {};
const sample = (object: {}) => {};
const intent = (object: {}) => {};
const draft = (object: {}) => {};

const publisher = model({
  input: {
    publishClicked: define.event(),
    $author: define.store<Author | null>(null),
    $draft: define.storeWritable<Draft | null>(null),
    publishArticleFx: define.effectCallable<Error>(),
  },
  props: {
    addArticle: define.event<Article>(),
    showError: define.event<Error>(),
    $pending: define.store(false),
    memes: define.group({
      $lol: define.store(false),
      $kek: define.store(true),
    }),
    // Features
    logger: define.feature({
      model: LoggerModel,
      active: false,
    }),
    // Modes
    stage: define.mode({
      defaultKey: 'validation',
      cases: {
        validation: ValidationModel,
        pending: PendingMode,
        success: NotificationFeature,
      },
    }),
  },
  impl: ({
    input: { $draft, $author, publishArticleFx },
    props: { addArticle, setPublishError, $pending },
    modes: { stage }, // mode lifecycle manager
    features: { logger }, // feature lifecycle manager
  }) => {
    sample({
      source: publishArticleFx.pending,
      target: $pending,
    });

    const publish = action({
      source: { $draft, $author },
      target: { setPublishError, publishArticleFx },
      commit: (target, { draft, author }) => {
        // Синхронная валидация
        if (draft.title.trim() === '') {
          return target.setPublishError('Title is empty');
        }

        target.publishArticleFx({ ...draft, authorId: author.id });
      },
    });

    action({
      clock: publishArticleFx.doneData,
      source: { $draft },
      target: { addArticle, setPublishError },
      commit: (target, publishedArticle) => {
        // Транзакционное обновление состояния
        target.addArticle(publishedArticle);
        target.$draft.reinit();
        target.setPublishError(null);
      },
    });

    action({
      clock: publishArticleFx.fail,
      source: { logErrorFx: logger.logFx },
      target: { addArticle, setPublishError },
      commit: (target, { error, params }) => {
        // Транзакционное обновление состояния
        target.logErrorFx({ error, params });
        target.setPublishError(error.message);
      },
    });
  },
});
