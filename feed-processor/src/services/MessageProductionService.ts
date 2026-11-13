import FeedRepository from "../repositories/FeedRepository";
import MessageRepository from "../repositories/MessageRepository";

export default class MessageProductionService {
    static async exec(filePath: string) {
        const items = FeedRepository.getFeedItems(filePath);
        await MessageRepository.produce(items);
    }
}
