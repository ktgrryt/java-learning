package cafe.ai;

import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.output.Response;
import java.util.List;

/** 本物の代わり。決まった言葉が入っているかどうかを、そのまま数の並びにする。 */
class KeywordEmbeddings implements EmbeddingModel {
    private static final List<String> WORDS = List.of("返品", "営業", "原価", "");

    @Override
    public Response<List<Embedding>> embedAll(List<TextSegment> segments) {
        return Response.from(segments.stream().map(segment -> toEmbedding(segment.text())).toList());
    }

    private static Embedding toEmbedding(String text) {
        float[] vector = new float[WORDS.size()];
        boolean any = false;
        for (int i = 0; i < WORDS.size() - 1; i++) {
            if (text.contains(WORDS.get(i))) {
                vector[i] = 1;
                any = true;
            }
        }
        vector[WORDS.size() - 1] = any ? 0.1f : 1;   // どの言葉も無い文章は、どれとも似ていない向きにする
        return Embedding.from(vector);
    }
}
