package cafe.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.langchain4j.data.message.ChatMessage;
import dev.langchain4j.data.message.SystemMessage;
import dev.langchain4j.data.message.UserMessage;
import dev.langchain4j.model.output.FinishReason;
import java.util.List;
import org.junit.jupiter.api.Test;

/** 要件を固定する参照専用のテスト。 */
class ReviewSummarizerTest {
    private final UsageLog usage = new UsageLog();

    @Test
    void returnsTheSummary() {
        ScriptedModel model = ScriptedModel.saying("味は好評だが、待ち時間が長い。");
        assertEquals("味は好評だが、待ち時間が長い。",
                new ReviewSummarizer(model, usage).summarize("おいしい。でも20分待ちました"));
    }

    @Test
    void instructionAndReviewAreSeparateMessages() {
        ScriptedModel model = ScriptedModel.saying("要約");
        new ReviewSummarizer(model, usage).summarize("ラテが最高");

        List<ChatMessage> messages = model.requests.get(0).messages();
        assertEquals(2, messages.size(), "メッセージは、指示と口コミの2つです");
        assertTrue(messages.get(0) instanceof SystemMessage s
                && s.text().equals(ReviewSummarizer.INSTRUCTION), "1つ目は、指示の SystemMessage です");
        assertTrue(messages.get(1) instanceof UserMessage u
                && u.singleText().equals("ラテが最高"), "2つ目は、口コミだけの UserMessage です");
    }

    @Test
    void outputIsLimited() {
        ScriptedModel model = ScriptedModel.saying("要約");
        new ReviewSummarizer(model, usage).summarize("ラテが最高");
        assertEquals(300, model.requests.get(0).maxOutputTokens());
    }

    @Test
    void cutOffSummaryIsNotUsed() {
        ScriptedModel model = ScriptedModel.saying("味は好評だが、待ち時");
        model.finishReason = FinishReason.LENGTH;
        assertThrows(IllegalStateException.class,
                () -> new ReviewSummarizer(model, usage).summarize("長い口コミ"));
        assertEquals(150, usage.totalTokens(), "途中で切れた回も、使ったトークンは請求されます");
    }

    @Test
    void blankReviewDoesNotCallTheModel() {
        ScriptedModel model = ScriptedModel.saying("（何か作り話）");
        assertEquals("", new ReviewSummarizer(model, usage).summarize("  \n"));
        assertEquals(0, model.requests.size());
    }

    @Test
    void usageIsAddedUp() {
        ScriptedModel model = ScriptedModel.saying("要約");
        ReviewSummarizer summarizer = new ReviewSummarizer(model, usage);
        summarizer.summarize("1件目");
        summarizer.summarize("2件目");
        assertEquals(300, usage.totalTokens());
    }
}
